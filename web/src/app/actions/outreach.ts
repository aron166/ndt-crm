"use server";

import { en } from "@/lib/en";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import { db } from "@/lib/db";
import { asActor, stampActor } from "@/lib/leads/actor-stamp";
import { proposeLostAfterCall, withdrawProposals } from "@/lib/leads/proposals";
import { NOT_FA } from "@/lib/companies/filters";
import { requireCrmUser, userLeadCtx } from "@/lib/actor";
import { setNextCall } from "@/lib/leads/next-call";
import { completeOpenLeadCallTasks, keepLeadDated } from "@/lib/leads/service";
import { advanceMembersForCall, findCallableMembers, findOpenLead, recordOutcome } from "@/lib/campaigns/service";
import type { CallOutcomeKey as CampaignCallOutcomeKey } from "@/lib/campaigns/rules";
import { loadSuppressionSet, isSuppressed } from "@/lib/suppression";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { budapestDay } from "@/lib/day";
import { reportError } from "@/lib/report-error";
import {
  CALLABLE_STATUSES,
  nextStatusFor,
  outcomeMeta,
  isCallOutcome,
  leavesCallOpen,
} from "@/lib/outreach/queue";
import { syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import { retryUnanswered } from "@/lib/leads/service";
import { audienceWhere } from "@/lib/marketing/audience-query";
import { recomputeCloseness } from "@/lib/enrichment/recompute";
import type { Prisma } from "@prisma/client";
import { leadPhone } from "@/lib/leads/lead-phone";
import { currentTenantId } from "@/lib/access/current";
import { homeSetting } from "@/lib/access/home";

// Companies the cockpit will call: callable status, alive, not under liquidation.
const callableWhere = (tenantId: number): Prisma.CompanyWhereInput => ({
  tenantId,
  deletedAt: null,
  pipelineStatus: { in: [...CALLABLE_STATUSES] },
  AND: [NOT_FA],
});

export interface CallCardContact {
  personId: number;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
}

export interface CallCardHistory {
  id: number;
  type: string | null;
  outcome: string | null;
  notes: string | null;
  occurredAt: string; // ISO
}

export interface CallCard {
  id: number;
  name: string;
  city: string | null;
  county: string | null;
  website: string | null;
  notes: string | null;
  pipelineStatus: string | null;
  lastInteractionDate: string | null; // ISO
  contacts: CallCardContact[]; // active contacts, primary first; pick which to call
  history: CallCardHistory[];
}

export interface CallSegment {
  id: number;
  name: string;
}

/** Company saved views, offered as ready-made calling rounds (marketing → calls). */
export async function getCallSegments(): Promise<CallSegment[]> {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  const views = await db.savedView.findMany({
    where: { tenantId, entityType: "company" },
    select: { id: true, name: true },
    orderBy: [{ position: "asc" }, { name: "asc" }],
  });
  return views;
}

/**
 * The call queue: callable companies, coldest first (never-contacted lead). When
 * a segment (company SavedView) is given, intersect its audience with the
 * callable set — so a marketing segment becomes a calling round.
 */
export async function getCallQueue(viewId?: number | null): Promise<CallCard[]> {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  let where: Prisma.CompanyWhereInput = callableWhere(tenantId);

  if (viewId) {
    const view = await db.savedView.findFirst({
      where: { id: viewId, tenantId, entityType: "company" },
      select: { filters: true },
    });
    if (view) {
      const resolved = await audienceWhere(view.filters, tenantId);
      // Intersect the segment with the base callable/alive guardrails so a
      // segment can only ever NARROW the queue, never bypass the contract.
      where = { AND: [callableWhere(tenantId), resolved] };
    }
  }

  const rows = await db.company.findMany({
    where,
    orderBy: [{ lastInteractionDate: { sort: "asc", nulls: "first" } }, { name: "asc" }],
    take: 60,
    select: {
      id: true,
      name: true,
      city: true,
      county: true,
      website: true,
      notes: true,
      pipelineStatus: true,
      lastInteractionDate: true,
      contacts: {
        where: { endedAt: null },
        orderBy: [{ isPrimary: "desc" }, { startedAt: "desc" }],
        select: {
          role: true,
          phone: true,
          email: true,
          person: {
            select: { id: true, firstName: true, lastName: true, phone: true, email: true },
          },
          leads: { where: { outcome: { in: ["open", "lost"] } }, orderBy: { id: "desc" }, take: 1, select: { sourceApp: true, customFields: true } },
        },
      },
      interactions: {
        orderBy: { occurredAt: "desc" },
        take: 4,
        select: { id: true, type: true, outcome: true, notes: true, occurredAt: true },
      },
    },
  });

  const suppressed = await loadSuppressionSet(tenantId);
  return rows.map((c) => {
    const contacts: CallCardContact[] = c.contacts
      .filter((ct) => !isSuppressed(ct.email ?? ct.person.email, suppressed) && !isSuppressed(ct.person.email, suppressed))
      .map((ct) => ({
      personId: ct.person.id,
      name: `${ct.person.lastName} ${ct.person.firstName}`.trim(),
      role: ct.role,
      // The number of their newest lead first, as on the lead itself.
      phone: leadPhone({ sourceApp: ct.leads[0]?.sourceApp ?? null, customFields: ct.leads[0]?.customFields, contact: ct }),
      email: ct.email ?? ct.person.email,
    }));
    return {
      id: c.id,
      name: c.name,
      city: c.city,
      county: c.county,
      website: c.website,
      notes: c.notes,
      pipelineStatus: c.pipelineStatus,
      lastInteractionDate: c.lastInteractionDate?.toISOString() ?? null,
      contacts,
      history: c.interactions.map((i) => ({
        id: i.id,
        type: i.type,
        outcome: i.outcome,
        notes: i.notes,
        occurredAt: i.occurredAt.toISOString(),
      })),
    };
  });
}

/**
 * Announce a call to the external pipeline (Make webhook). The CRM's outbound
 * half of the call loop: POST the call-started event to CALL_WEBHOOK_URL so the
 * Make scenario can dial the phone (Tasker) + start recording. Returns a callId
 * the caller can thread through to correlate the later transcript result.
 */
export interface CallStartInput {
  companyId: number;
  personId?: number | null;
  contactName?: string | null;
  phone?: string | null;
}

export async function startCall(
  input: CallStartInput,
): Promise<{ callId: string } | { error: string }> {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const url = homeSetting(tenantId, "CALL_WEBHOOK_URL");
  if (!url) return { error: "The call webhook is not set (CALL_WEBHOOK_URL)" };

  // Scope the company to the tenant before announcing a call for it.
  const company = await db.company.findFirst({
    where: { id: input.companyId, tenantId, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!company) return { error: "Company not found" };

  if (input.personId != null) {
    const person = await db.person.findFirst({
      where: { id: input.personId, tenantId },
      select: { id: true },
    });
    if (!person) return { error: "Person not found" };
  }

  const callId = crypto.randomUUID();
  const payload = {
    event: "call_started",
    callId,
    tenantId,
    companyId: company.id,
    company: company.name,
    personId: input.personId ?? null,
    contact: input.contactName ?? null,
    phone: input.phone ?? null,
    startedAt: new Date().toISOString(),
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { error: `Webhook hiba (${res.status})` };
  } catch {
    return { error: "Webhook unreachable" };
  }
  return { callId };
}

export interface RecordCallInput {
  companyId: number;
  personId?: number | null;
  outcome: string; // CALL_OUTCOMES key
  notes?: string;
  followupDate?: string | null; // yyyy-mm-dd → schedules a follow-up call task
  durationSec?: number | null; // call length, appended to the interaction note
  /** Log the call but leave the company's status alone (a wrong number does not junk a paying customer). */
  keepStatus?: boolean;
  /** With "note_only": we did talk, so the log says "reached" instead of a plain note. */
  logAs?: "reached";
}

export interface RecordCallResult {
  success: true;
  newStatus: string | null; // the status the company moved to, or null if unchanged
  taskCreated: boolean;
  /** The campaign refused the touch (stale or raced member); the call was logged anyway. */
  memberError?: string;
}

/**
 * Record one /calls cockpit tap through the one call-outcome writer (C1, 2026-11-12):
 * - the company waits for a call in a campaign: the touch is that campaign's recordOutcome
 *   (call log, company status, lead link or promotion, member, event, automations, audit);
 *   the company's other campaigns waiting for a call advance without a second call log;
 * - otherwise: the call log and company status here, linked to the company's open lead,
 *   whose open call tasks are done (the call happened), as on the lead page.
 * The optional follow-up task is created after the call is logged, on the lead when there is one.
 */
export async function recordCall(
  input: RecordCallInput,
): Promise<RecordCallResult | { error: string }> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return { error: en(ctx.error) };
  if (!isCallOutcome(input.outcome)) return { error: "Unknown outcome" };
  const outcome = input.outcome as CampaignCallOutcomeKey;

  const company = await db.company.findFirst({
    where: { id: input.companyId, tenantId, deletedAt: null },
    select: { id: true, name: true, pipelineStatus: true },
  });
  if (!company) return { error: "Company not found" };

  if (input.personId != null) {
    const person = await db.person.findFirst({
      where: { id: input.personId, tenantId },
      select: { id: true },
    });
    if (!person) return { error: "Person not found" };
  }

  const followupRaw = input.followupDate?.trim();
  const followupDate = followupRaw ? new Date(followupRaw) : null;
  if (followupDate && Number.isNaN(followupDate.getTime())) {
    return { error: "Invalid call back date" };
  }
  // The form gives a day: today is still fine.
  if (followupDate && budapestDay(followupDate) < budapestDay(new Date())) return { error: "The call time must be in the future." };

  const meta = outcomeMeta(input.outcome)!;
  const logAs = input.logAs === "reached" && outcome === "note_only" ? "reached" as const : undefined;
  const interactionOutcome = logAs ?? meta.interactionOutcome;
  const newStatus = input.keepStatus ? null : nextStatusFor(input.outcome, company.pipelineStatus);
  const personId = input.personId ?? null;
  const now = new Date();
  const campaignCtx = { tenantId, userId: ctx.userId };
  let leadId: number | null = null;
  /** Nobody answered: the try is counted on a lead being chased, and the lead is not due today any more, as on the lead page. */
  const unanswered = async (tx: Prisma.TransactionClient, id: number) => {
    await tx.lead.updateMany({
      where: { id, tenantId, attempts: { lt: MAX_ATTEMPTS }, OR: [{ status: null }, { status: { in: ["new", "contacting"] } }] }, data: { attempts: { increment: 1 } },
    });
    if (!followupDate) await retryUnanswered(tx, tenantId, id, now);
  };

  // The member of the CALLED person gets the full touch (no person picked: the first member).
  // Calling someone else of the company logs the call on that person and still advances the
  // company's members; a member that refuses (stale, raced) never loses the call: it is logged
  // below and the member error is returned (Vanda #205-a, b).
  const members = await findCallableMembers(tenantId, company.id);
  const first = members.find((m) => input.personId == null || m.personId === input.personId);
  let memberError: string | undefined;
  let logged = false;
  if (first) {
    const r = await recordOutcome(campaignCtx, first.slug, {
      member_id: first.memberId, outcome,
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      ...(input.durationSec ? { duration_sec: input.durationSec } : {}),
      ...(followupRaw ? { followup_date: followupRaw } : {}),
    }, now, { keepStatus: input.keepStatus === true, logAs });
    if ("error" in r) {
      memberError = r.error;
      reportError("outreach.recordCall.member", new Error(r.error), { companyId: company.id, memberId: first.memberId });
    } else {
      logged = true;
      leadId = r.lead?.id ?? (await findOpenLead(db, tenantId, company.id, personId ?? first.personId))?.id ?? null;
    }
  }
  if (!logged) {
    // A quick outcome tap needn't carry a typed note: fall back to the label so the
    // append-only log still says what happened. Append the call length when known.
    const base = input.notes?.trim() || meta.label;
    const dur = input.durationSec && input.durationSec > 0 ? Math.round(input.durationSec) : null;
    const notes = dur ? `${base} · ${Math.floor(dur / 60)}:${String(dur % 60).padStart(2, "0")}` : base;
    const lead = await findOpenLead(db, tenantId, company.id, personId);
    leadId = lead?.id ?? null;

    // Core write is atomic: the call log, the lead's call tasks and the status/freshness move land together.
    const interaction = await db.$transaction(async (tx) => {
      await stampActor(tx, { userId: ctx.userId });
      // The lead before its tasks and calls, as everywhere: two saves at once must not wait for each other.
      if (leadId != null) await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${tenantId} FOR UPDATE`;
      const it = await tx.interaction.create({
        data: {
          tenantId, companyId: company.id, personId, leadId, userId: ctx.userId,
          type: "call", direction: "outbound", notes, outcome: interactionOutcome, occurredAt: now,
        },
      });
      if (leadId != null && (!leavesCallOpen(outcome, lead?.status) || followupDate)) await completeOpenLeadCallTasks(tx, leadId, tenantId, now);
      if (!followupDate) await proposeLostAfterCall(tx, tenantId, lead, outcome, it.id, input.notes);
      if (leadId != null && outcome === "no_answer") await unanswered(tx, leadId);
      await tx.company.update({
        where: { id: company.id },
        data: { lastInteractionDate: now, updatedAt: now, ...(newStatus !== null ? { pipelineStatus: newStatus } : {}) },
      });
      return it;
    });
    await recomputeCloseness({ tenantId, companyId: company.id, personId });
    await audit("interaction", interaction.id, "create", null, {
      type: "call", outcome: interactionOutcome, companyId: company.id, personId, leadId,
    });
    if (newStatus !== null) {
      await audit("company", company.id, "update", { pipelineStatus: company.pipelineStatus }, { pipelineStatus: newStatus });
    }
  }

  if (members.length) await advanceMembersForCall(campaignCtx, company.id, outcome, now, first?.campaignId);

  // Follow-up task is a convenience on top: created after the call is safely
  // logged so it can never roll back the interaction.
  const task = followupDate
    ? await db.task.create({
        data: {
          tenantId, companyId: company.id, personId, leadId, assignedToId: ctx.userId,
          title: `Visszahívás: ${company.name}`, type: "call", category: "revenue_generating",
          status: "created", dueDate: followupDate,
        },
      })
    : null;
  // They were reached and did not say no: an older "close it?" on the lead is over, whichever way the call was logged.
  if (leadId != null && (outcome === "interested" || outcome === "wants")) await withdrawProposals(db, tenantId, leadId);
  if (followupDate && leadId != null) {
    // Same as a plain callback on the lead page: the lead's next step is this call. After a campaign touch the lead has its
    // own next step, unless it is parked: then nothing else would keep it parked until this date.
    const id = leadId;
    await asActor({ userId: ctx.userId }, (tx) => setNextCall(tx, tenantId, id, "Visszahívás", followupDate, { onlyParked: logged }));
  }
  if (task) {
    await audit("task", task.id, "create", null, {
      title: task.title,
      dueDate: followupDate?.toISOString() ?? null,
      leadId,
    });
  }

  if (leadId != null) {
    // Logged by the campaign: that call is saved already, so the lead follows here.
    if (outcome === "no_answer" && logged) {
      const id = leadId;
      await asActor({ userId: ctx.userId }, (tx) => unanswered(tx, id));
    }
    await keepLeadDated(leadId, tenantId, now);
    // A call that moved takes its calendar entry along. Never throws.
    await syncLeadCallbackEvents(tenantId, leadId);
  }

  revalidatePath("/calls");
  revalidatePath(`/companies/${company.id}`);
  if (leadId != null) revalidatePath(`/leads/${leadId}`);
  return { success: true, newStatus, taskCreated: Boolean(task), ...(memberError ? { memberError: en(memberError) } : {}) };
}
