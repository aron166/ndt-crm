import { salesRules } from "@/lib/sales-setup";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { reportError } from "@/lib/report-error";
import { resolveDemoHost } from "@/lib/booking/queries";
import { stampActor } from "./actor-stamp";
import { getLeadTransitions } from "./queries";
import { findDoNotCall } from "./do-not-call";
import { withdrawProposals } from "./proposals";
import { findHeldReplies } from "./reply-check";
import { LIFECYCLE_TASK_TAG, changeLeadStatus, wakesToStage, writeLeadTransition } from "./service";
import {
  CLOSED_STAGES, NOTHING_DUE, REPLY_CONFIRMED_EVENT, REPLY_DISMISSED_EVENT, buildDigest, findTransition, planTransition, slaDeadline,
  type Digest, type DigestLead,
} from "./lifecycle";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import { budapestDay } from "@/lib/day";
import { OPEN_WORK, works, type WorkRow } from "@/lib/work/read";
import { WORK_KIND_HU } from "@/lib/work/work";

// W2 lifecycle automations, DB side. They create TASKS and move stages along
// the transition table; nothing here sends an email, SMS or message to a lead.
// Time-based parts run from the daily cron (Vercel Hobby: once a day, 08:00
// Budapest in winter), so an SLA miss is noticed at the next morning sweep.

export const SWEEP_SELECT = {
  id: true, status: true, attempts: true, assignedToId: true, offerType: true,
  nextAction: true, nextDue: true, statusEnteredAt: true, recallReason: true, recallDate: true,
  companyId: true, createdAt: true,
  company: { select: { name: true } },
  people: MAIN_PERSON, contact: { select: { personId: true, person: { select: { firstName: true, lastName: true } } } },
} as const;

type SweepLead = {
  id: number; companyId: number | null;
  company: { name: string } | null;
  contact: { personId: number | null; person: { firstName: string; lastName: string } | null } | null;
};

export function who(l: SweepLead): string {
  const p = l.contact?.person;
  return p ? `${p.lastName} ${p.firstName}`.trim() : l.company?.name ?? `Lead #${l.id}`;
}

const FIRST_CALL = "Első hívás (SLA)";

/** Whose lead it is when nobody took it: Péter, else Áron (tenants.settings.demoHosts); null when neither is set. */
const defaultOwner = async (tenantId: number) => (await resolveDemoHost(tenantId, "peter")) ?? (await resolveDemoHost(tenantId, "aron"));

/** The first call of a new lead: owner, next step, deadline, history row, call task. */
async function openFirstCall(
  tx: Prisma.TransactionClient, tenantId: number,
  lead: Prisma.LeadGetPayload<{ select: typeof SWEEP_SELECT }>,
  o: { ownerId: number | null; due: Date; enteredAt: Date; now: Date; event: string; fromStatus: string | null; userId?: number | null; agentId?: string; hasCall?: boolean },
): Promise<void> {
  await stampActor(tx, { userId: o.userId ?? null, agentId: o.agentId ?? (o.userId == null ? "system" : null) });
  await tx.lead.updateMany({
    where: { id: lead.id, tenantId },
    data: { assignedToId: o.ownerId, nextAction: FIRST_CALL, nextDue: o.due, statusEnteredAt: o.enteredAt },
  });
  await tx.leadStatusHistory.create({
    data: { tenantId, leadId: lead.id, fromStatus: o.fromStatus, toStatus: "new", event: o.event, actorUserId: o.userId ?? null, actorAgentId: o.agentId ?? null, at: o.now },
  });
  if (o.hasCall) return;
  await tx.task.create({
    data: {
      tenantId, leadId: lead.id, companyId: lead.companyId, personId: lead.contact?.personId ?? null,
      assignedToId: o.ownerId, title: `${FIRST_CALL}: ${who(lead)}`, type: "call", category: "revenue_generating",
      status: "created", dueDate: o.due, setMembership: [LIFECYCLE_TASK_TAG],
    },
  });
}

/**
 * The SLA timer (spec 4, row 1), run right after a lead is created (post-commit,
 * like the lead_created automations). Owner defaults to Péter (demoHosts.peter),
 * next action = first call, due = 1 working hour or next morning 9:30, plus the
 * call task. Fail-safe: an error is reported, never thrown into the intake; the
 * morning sweep starts what stayed behind. True when it started the lead now.
 */
export async function startLeadLifecycle(tenantId: number, leadId: number, now: Date = new Date()): Promise<boolean> {
  try {
    const lead = withMain(await db.lead.findFirst({ where: { id: leadId, tenantId }, select: SWEEP_SELECT }));
    if (!lead || lead.status !== "new" || lead.nextDue) return false;
    const ownerId = lead.assignedToId ?? (await defaultOwner(tenantId));
    const due = slaDeadline(lead.createdAt, await salesRules(tenantId));
    await db.$transaction((tx) => openFirstCall(tx, tenantId, lead, {
      ownerId, due, enteredAt: lead.statusEnteredAt ?? lead.createdAt, now, event: "lead_created", fromStatus: null,
    }));
    return true;
  } catch (err) {
    reportError("leads.startLeadLifecycle", err, { leadId });
    return false;
  }
}

/** Row lock, then "does it still wait?": two clicks, or a click and the sync, cannot both decide. */
export async function lockHeldReply(tx: Prisma.TransactionClient, tenantId: number, leadId: number) {
  await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${tenantId} FOR UPDATE`;
  return (await findHeldReplies(tx, tenantId, leadId))[0] ?? null;
}

/**
 * A reply that waited for a check is a lead: the normal new-lead flow starts now, with the deadline counted from now.
 * Returns null when it does not wait (any more). Leads from before the check already ran the lead_created rules and may
 * hold late call tasks: those are replaced by one and the rules do not run twice. A call still ahead is kept with its date:
 * somebody may have agreed it a moment ago (the audit row that ends the waiting is written after the save).
 */
export async function startHeldReply(
  tenantId: number, leadId: number, { keepNo, ...by }: { userId: number | null; agentId?: string; /** This caller does not answer "close it?". */ keepNo?: boolean }, now: Date = new Date(),
): Promise<{ due: Date } | null> {
  const defaultOwner = await resolveDemoHost(tenantId, "peter");
  const due = slaDeadline(now, await salesRules(tenantId));
  const done = await db.$transaction(async (tx) => {
    if (!(await lockHeldReply(tx, tenantId, leadId))) return null;
    const lead = withMain(await tx.lead.findFirst({
      where: { id: leadId, tenantId },
      select: { ...SWEEP_SELECT, source: true, sourceApp: true, channel: true, campaign: true, serviceInterest: true, message: true, tier: true },
    }));
    if (!lead) return null;
    if (keepNo && (await tx.leadProposal.count({ where: { tenantId, leadId, status: "pending" } })) > 0) return null;
    await withdrawProposals(tx, tenantId, leadId); // "it is a lead" answers "close it?" too
    const started = await tx.leadStatusHistory.count({ where: { tenantId, leadId, event: "lead_created" } });
    const open = { tenantId, leadId, type: "call", status: { in: ["created", "in_progress"] } };
    const ahead = await tx.task.findFirst({ where: { ...open, dueDate: { gt: now } }, orderBy: { updatedAt: "desc" }, select: { id: true, dueDate: true } });
    await tx.task.updateMany({ where: { ...open, ...(ahead ? { id: { not: ahead.id } } : {}) }, data: { status: "cancelled" } });
    const callAt = ahead?.dueDate ?? due;
    await openFirstCall(tx, tenantId, lead, {
      ownerId: lead.assignedToId ?? defaultOwner, due: callAt, enteredAt: now, now, event: REPLY_CONFIRMED_EVENT, fromStatus: "new", hasCall: ahead != null, ...by,
    });
    return { lead, first: started === 0, due: callAt };
  });
  if (!done) return null;
  const { lead } = done;
  audit("lead", leadId, "update", { nextAction: lead.nextAction }, { nextAction: FIRST_CALL, event: REPLY_CONFIRMED_EVENT },
    { tenantId, actor: by.userId != null ? "user" : "agent", actorAgentId: by.agentId });
  if (done.first) {
    const company = lead.company?.name ?? null;
    await runAutomations({
      type: "lead_created", tenantId, leadId, companyId: lead.companyId, personId: lead.contact?.personId ?? null, companyName: company,
      skipActionTypes: OUTBOUND_ACTION_TYPES,
      fields: {
        company, source: lead.source, channel: lead.channel, campaign: lead.campaign,
        serviceInterest: lead.serviceInterest, message: lead.message, sourceApp: lead.sourceApp, tier: lead.tier,
      },
    });
  }
  return { due: done.due };
}

type Reader = Pick<Prisma.TransactionClient, "lead" | "leadStatusHistory" | "auditLog" | "interaction">;
/** When they wrote it (ms): the hot reply, and the no this lead was closed on (0 = not known: then not after the close). */
interface HotAfterNo { hotAt: number; noAt: number }

/**
 * The only two closes a new hot reply may undo: "Nem lead", and the sync's own (before 2026-12-22 it could close) when the
 * reply is newer than that no. Not when a person changed the lead or called about it since.
 */
async function reopenable(client: Reader, tenantId: number, leadId: number, agentId: string, h: HotAfterNo) {
  const lead = await client.lead.findFirst({ where: { id: leadId, tenantId, status: "lost", outcome: "lost", convertedDealId: null }, select: { assignedToId: true } });
  if (!lead) return null;
  const [close, before] = await client.leadStatusHistory.findMany({
    where: { tenantId, leadId }, orderBy: { id: "desc" }, take: 2, select: { event: true, actorUserId: true, actorAgentId: true, at: true },
  });
  if (close?.event !== "lead_lost") return null;
  const called = await client.interaction.findFirst({ where: { tenantId, leadId, type: "call", userId: { not: null }, createdAt: { gte: close.at } }, select: { id: true } });
  if (called) return null;
  if (before?.event === REPLY_DISMISSED_EVENT) return { ...lead, closedBy: before.actorUserId };
  if (close.actorUserId != null || close.actorAgentId !== agentId || h.hotAt <= (h.noAt || close.at.getTime())) return null;
  const changed = await client.auditLog.findFirst({
    where: { tenantId, entityType: "lead", entityId: leadId, actorUserId: { not: null }, occurredAt: { gte: close.at } }, select: { id: true },
  });
  return changed ? null : { ...lead, closedBy: null };
}

/**
 * They turned hot after a no: open again, with the one call task the reopen makes. The caller must know the hot reply is new.
 * False when this close must stand.
 */
export async function reopenOnHotReply(tenantId: number, leadId: number, agentId: string, h: HotAfterNo): Promise<boolean> {
  const lead = await reopenable(db, tenantId, leadId, agentId, h);
  if (!lead) return false;
  let gone = false;
  try {
    const r = await changeLeadStatus(leadId, "new", { tenantId, userId: null, actor: "agent", actorAgentId: agentId }, {
      event: "inbound_received", fireAutomations: false,
      ...(lead.assignedToId == null ? { ownerId: (await resolveDemoHost(tenantId, "peter")) ?? lead.closedBy ?? undefined } : {}),
      first: async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${tenantId} FOR UPDATE`;
        if (await reopenable(tx, tenantId, leadId, agentId, h)) return;
        gone = true;
        throw new Error("this close must stand");
      },
    });
    if (!("error" in r)) return true;
    // Another run may have reopened it between the two reads; anything else must not pass silently.
    if (!(await reopenable(db, tenantId, leadId, agentId, h))) return false;
    throw new Error(`reopen refused: ${r.error}`);
  } catch (err) {
    if (gone) return false;
    throw err;
  }
}

export interface SweepResult {
  /** New leads whose first call was never set up at intake, started now. */
  started: number;
  slaEscalated: number;
  recallWoken: number;
  recallLost: number;
  errors: number;
}

/** Younger than this, the intake may still be setting the lead up itself. */
const INTAKE_MS = 10 * 60_000;

/**
 * The daily sweep's write half: first the new leads whose set-up failed at intake
 * get their owner, date and first call; then SLA escalation (new lead past its first-call
 * deadline: a task for Áron, once per lead) and recall wake-up (recall_date
 * reached: back to the stage it stood at, with one call; a second unreachable cycle
 * ends as lost). Each lead in its own transaction, so one bad row does not
 * stop the rest.
 */
export async function runLifecycleSweep(tenantId: number, now: Date = new Date()): Promise<SweepResult> {
  const out: SweepResult = { started: 0, slaEscalated: 0, recallWoken: 0, recallLost: 0, errors: 0 };
  const table = await getLeadTransitions(tenantId);
  const aronId = await resolveDemoHost(tenantId, "aron");
  // An open lead cannot move without an owner: one that has none gets the default one here, or it would be refused every day.
  const owner = await defaultOwner(tenantId);
  const rules = await salesRules(tenantId);
  const refused = (leadId: number, why: string) => {
    out.errors++;
    reportError("leads.sweep.refused", new Error(why), { leadId });
  };

  // 1. SLA missed on new leads.
  // A new lead with no timer (intake hook failed, or pre-W2) counts from its SLA deadline.
  // A reply that waits for a check has no call to be late with.
  const held = await findDoNotCall(tenantId);
  const unstarted = await db.lead.findMany({
    where: { tenantId, id: { notIn: held }, status: "new", outcome: "open", convertedDealId: null, nextDue: null, createdAt: { lt: new Date(now.getTime() - INTAKE_MS) } },
    select: { id: true },
  });
  for (const { id } of unstarted) if (await startLeadLifecycle(tenantId, id, now)) out.started++;
  const late = (await db.lead.findMany({
    where: { tenantId, id: { notIn: held }, status: "new", outcome: "open", convertedDealId: null, OR: [{ nextDue: { lt: now } }, { nextDue: null }] },
    select: SWEEP_SELECT,
  })).filter((l) => l.nextDue != null || slaDeadline(l.createdAt, rules).getTime() < now.getTime());
  for (const lead of late.map(withMain)) {
    try {
      const t = findTransition(table, "new", "sla_missed");
      if (!t) break;
      // Once per stay in `new` (a reopened lead escalates again).
      const already = await db.leadStatusHistory.findFirst({
        where: { tenantId, leadId: lead.id, event: "sla_missed", ...(lead.statusEnteredAt ? { at: { gte: lead.statusEnteredAt } } : {}) },
        select: { id: true },
      });
      if (already) continue;
      const plan = planTransition(lead, t, {
        ownerId: lead.assignedToId ?? owner,
        tasks: [{ title: "SLA lejárt, hívd most", type: "call", dueDate: now, escalate: true }],
        nextAction: lead.nextAction ?? "Első hívás (SLA)", nextDue: lead.nextDue ?? now, rules,
      }, now);
      if ("error" in plan) { refused(lead.id, plan.error); continue; }
      await db.$transaction((tx) => writeLeadTransition(tx, {
        leadId: lead.id, tenantId, fromStatus: lead.status, transition: t, plan,
        companyId: lead.companyId, personId: lead.contact?.personId ?? null, who: who(lead),
        actorUserId: null, actorAgentId: "w2_sweep", escalationUserId: aronId, now,
      }));
      out.slaEscalated++;
    } catch (err) {
      out.errors++;
      reportError("leads.sweep.sla", err, { leadId: lead.id });
    }
  }

  // 2. Recall wake-up.
  const due = await db.lead.findMany({
    where: { tenantId, id: { notIn: held }, status: "recall", outcome: "open", convertedDealId: null, recallDate: { lte: now } },
    select: SWEEP_SELECT,
  });
  for (const lead of due.map(withMain)) {
    try {
      const cycles = lead.recallReason === "unreachable"
        ? await db.leadStatusHistory.count({ where: { tenantId, leadId: lead.id, event: "attempts_exhausted" } })
        : 0;
      const event = cycles >= 2 ? "recall_unreachable_twice" : "recall_date_reached";
      const row = findTransition(table, "recall", event);
      // It goes on where it stood: a pause takes no stage away.
      const t = row && event === "recall_date_reached" ? { ...row, to: await wakesToStage(db, tenantId, lead.id) } : row;
      if (!t) { refused(lead.id, `no transition: ${event}`); continue; }
      const plan = planTransition(lead, t, { ownerId: lead.assignedToId ?? owner, rules }, now);
      if ("error" in plan) { refused(lead.id, plan.error); continue; }
      await db.$transaction((tx) => writeLeadTransition(tx, {
        leadId: lead.id, tenantId, fromStatus: lead.status, transition: t, plan,
        companyId: lead.companyId, personId: lead.contact?.personId ?? null, who: who(lead),
        actorUserId: null, actorAgentId: "w2_sweep", escalationUserId: aronId, now,
      }));
      if (event === "recall_unreachable_twice") out.recallLost++; else out.recallWoken++;
    } catch (err) {
      out.errors++;
      reportError("leads.sweep.recall", err, { leadId: lead.id });
    }
  }
  return out;
}

/**
 * The 08:00 digest (spec 4, last line): due today, overdue, past max age, no
 * next action, and the jobs that wait for a step. Returned as data + text; the Telegram send is a separate lane.
 */
export async function getDailyDigest(tenantId: number, now: Date = new Date()): Promise<Digest & { jobs: WorkRow[] }> {
  const held = await findDoNotCall(tenantId);
  const rows = await db.lead.findMany({
    where: { tenantId, id: { notIn: held }, outcome: "open", convertedDealId: null, status: { notIn: [...CLOSED_STAGES] } },
    select: { ...SWEEP_SELECT, assignedTo: { select: { name: true } } },
    orderBy: { nextDue: { sort: "asc", nulls: "first" } },
    take: 500,
  });
  const jobs = (await works(tenantId, OPEN_WORK, now)).filter((w) => w.due && budapestDay(w.due) <= budapestDay(now));
  const leads: DigestLead[] = rows.map(withMain).map((r) => ({
    id: r.id, name: who(r), status: r.status, ownerName: r.assignedTo?.name ?? null, attempts: r.attempts,
    nextAction: r.nextAction, nextDue: r.nextDue, statusEnteredAt: r.statusEnteredAt, recallDate: r.recallDate,
  }));
  const digest = buildDigest(leads, now, await salesRules(tenantId));
  if (jobs.length === 0) return { ...digest, jobs };
  const lines = [`Mai és lejárt munkák (${jobs.length})`, ...jobs.map((w) => `- ${w.customer}: ${WORK_KIND_HU[w.kind]}, ${w.title}${w.owner ? ` (${w.owner})` : ""}`)]; // PROPOSAL copy
  return { ...digest, jobs, text: leads.length === 0 || digest.text === NOTHING_DUE ? lines.join("\n") : [digest.text, ...lines].join("\n") };
}
