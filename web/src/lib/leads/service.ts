import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, type AuditOptions } from "@/lib/audit";
import { runAutomations } from "@/lib/automations/engine";
import { recomputeCloseness } from "@/lib/enrichment/recompute";
import { asActor, stampActor, SYSTEM } from "./actor-stamp";
import { setNextCall } from "./next-call";
import { proposeLost, withdrawProposals } from "./proposals";
import { getLeadStatuses, getLeadTransitions, getQualificationQuestions, getScriptVariants } from "./queries";
import { leadStatusLabel } from "./statuses";
import {
  planCallOutcome, LEAD_OUTCOMES, LOST_REASON_MIN, LOST_REASON_MAX,
  RECALL_STATUS, bookingIssue, type LeadOutcome,
} from "./outcomes";
import { callOutcomeSchema } from "./outcomes-schema";
import { LOST_NOTE_MAX,
  addWorkdays, CLOSED_STAGES, entryTasks, isLostReason, matchLostReason, planTransition, transitionsBetween, findTransition, type LostReason,
  type LeadTransition, type OfferType, type TransitionInput, type TransitionPlan,
} from "./lifecycle";
import {
  parseAnswers, answersFrom, answerSourcesFrom, withAnswers, effectiveAnswers, legacyAnswers,
} from "./qualification";
import { computeTier } from "./tier";
import { isMachineSale, machinePipelineIdFrom } from "./machine-sales";
import { reportError } from "@/lib/report-error";
import { budapestDay } from "@/lib/day";
import { jobOffers, jobStart, sinceJob } from "./deal";
import { agreedAhead, isAgreedCall } from "./agreed";
import { heldVisit, offerLabel, winAccepts } from "./next-move";
import { OFFER_TYPE_BY_TEMPLATE, type OfferTemplate } from "@/lib/offers/offer";
import { leavesCallOpen } from "@/lib/outreach/queue";
import { LEAD_CALL_TO_CAMPAIGN_OUTCOME } from "@/lib/campaigns/rules";
import { AUTO_OUTCOME_LABELS } from "@/lib/calls/auto-outcome";
import { CALLBACK_TAG, syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import { DEFAULT_BOOKING_MINUTES, conflictsFor } from "@/lib/booking/conflicts";
import { loadBookings, resolveDemoHost } from "@/lib/booking/queries";
import { worksInTenant } from "@/lib/access/membership";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

// The ONE write path for lead process changes — used by the server actions (UI)
// and the public /api/leads routes alike, so the rules can't drift between the
// two. Transport-agnostic: no FormData, no NextResponse, no revalidatePath.

export interface LeadCtx {
  tenantId: number;
  /** `users.id` of the acting human, null for app/agent callers. */
  userId: number | null;
  actor: "user" | "agent";
  /** App slug / agent id for audit attribution when actor = agent. */
  actorAgentId?: string;
}

const whoIs = (ctx: LeadCtx) => ({ userId: ctx.userId, agentId: ctx.actorAgentId });

function auditOpts(ctx: LeadCtx): AuditOptions {
  return { tenantId: ctx.tenantId, actor: ctx.actor, actorAgentId: ctx.actorAgentId };
}

type Result<T = object> = ({ success: true } & T) | { error: string };

const LEAD_EVENT_SELECT = {
  status: true, outcome: true, companyId: true, source: true, serviceInterest: true,
  estimatedValue: true, convertedDealId: true, assignedToId: true, lostReason: true, lostNote: true,
  channel: true, campaign: true,
  attempts: true, offerType: true, intent: true, nextAction: true, nextDue: true, statusEnteredAt: true,
  recallDate: true, recallReason: true,
  company: { select: { name: true } },
  people: MAIN_PERSON, contact: { select: { personId: true, person: { select: { firstName: true, lastName: true } } } },
} satisfies Prisma.LeadSelect;
type LeadRow = Prisma.LeadGetPayload<{ select: typeof LEAD_EVENT_SELECT }>;

async function loadLead(id: number, tenantId: number): Promise<LeadRow | null> {
  return withMain(await db.lead.findFirst({ where: { id, tenantId }, select: LEAD_EVENT_SELECT }));
}

function eventFields(lead: LeadRow, over: Record<string, string | number | null> = {}) {
  return {
    company: lead.company?.name ?? null,
    status: lead.status,
    outcome: lead.outcome,
    channel: lead.channel,
    source: lead.source,
    serviceInterest: lead.serviceInterest,
    estimatedValue: lead.estimatedValue != null ? Number(lead.estimatedValue) : null,
    ...over,
  };
}

/**
 * The lead's open callback/call tasks are done — the call happened, or the card
 * moved on. Shared by changeLeadStatus and logLeadCallOutcome so the two
 * directions of the task↔kanban sync cannot drift, and so a second callback task
 * can never exist alongside the first (Péter: "duplication structurally
 * impossible"). Takes a tx client so it can run inside the outcome transaction.
 */
export async function completeOpenLeadCallTasks(
  tx: Pick<typeof db, "task">,
  leadId: number,
  tenantId: number,
  now: Date,
  opts: { keepLifecycle?: boolean; keepIds?: number[]; keepAgreedSince?: Date } = {},
): Promise<number> {
  const { count } = await tx.task.updateMany({
    where: {
      tenantId, leadId, type: "call", status: { in: ["created", "in_progress"] },
      ...(opts.keepIds?.length ? { id: { notIn: opts.keepIds } } : {}),
      // A result entered late says nothing about a call somebody made a date for after it.
      // One that is moved keeps its first day (callback.ts), so a scheduled call that is still ahead stays whenever it was made.
      ...(opts.keepAgreedSince ? { AND: [
        { OR: [{ createdAt: { lte: opts.keepAgreedSince } }, { setMembership: { has: LIFECYCLE_TASK_TAG } }] },
        { OR: [{ setMembership: { equals: null } }, { NOT: { setMembership: { has: CALLBACK_TAG } } }, { dueDate: null }, { dueDate: { lte: now } }] },
      ] } : {}),
      // A stage move retires lifecycle follow-ups as CANCELLED (writeLeadTransition), not done.
      // set_membership is NULL on tasks made without tags, and NOT (NULL has x) would skip exactly those.
      ...(opts.keepLifecycle ? { OR: [{ setMembership: { equals: null } }, { NOT: { setMembership: { has: LIFECYCLE_TASK_TAG } } }] } : {}),
    },
    data: { status: "done", completedAt: now },
  });
  return count;
}

/** An open lead must never leave a call without a date: undated, it is on nobody's list for today or later. */
export async function keepLeadDated(leadId: number, tenantId: number, now: Date): Promise<void> {
  const lead = await db.lead.findFirst({
    where: { id: leadId, tenantId, outcome: "open", convertedDealId: null, nextDue: null }, select: { nextAction: true, recallDate: true },
  });
  if (!lead) return;
  const nextDue = lead.recallDate && lead.recallDate > now ? lead.recallDate : addWorkdays(now, 1);
  await asActor(SYSTEM, (tx) => tx.lead.updateMany({
    where: { id: leadId, tenantId, nextDue: null },
    data: { nextDue, nextAction: lead.nextAction ?? "Következő lépés megadása" }, // PROPOSAL copy
  }));
}

type OpenCall = { title: string; dueDate: Date | null; setMembership: string[] | null };
/** Our own tasks are titled "step: who", and the step is what the lead's next action says. */
const stepOf = (t: { title: string }) => t.title.split(": ")[0];
const isStep = (t: { title: string }, nextAction: string | null) => nextAction != null && `${t.title}: `.startsWith(`${nextAction}: `);

const isPlanned = (t: OpenCall) => !!t.setMembership?.includes(LIFECYCLE_TASK_TAG);

/**
 * The open calls an unanswered call says nothing about: the ones agreed for after it. For a call entered on a later day also
 * the ones planned for after its day, once the lead is being chased. `calledAt` is when the call was made.
 */
async function callsStillAhead(tenantId: number, leadId: number, lead: { status: string | null; recallReason: string | null }, calledAt: Date, now: Date) {
  const late = budapestDay(calledAt) < budapestDay(now);
  const open = await db.task.findMany({
    where: { tenantId, leadId, type: "call", status: { in: ["created", "in_progress"] }, dueDate: { gt: calledAt } },
    select: { id: true, title: true, dueDate: true, setMembership: true }, orderBy: [{ dueDate: "asc" }, { id: "asc" }],
  });
  return open.filter((t) => isAgreedCall(t, lead)
    || (late && lead.status === "contacting" && isPlanned(t) && budapestDay(t.dueDate!) > budapestDay(calledAt)));
}

/** Did somebody make or move a date with the customer after the call an app reports only now? Then the app's news is the older one. */
async function agreedSince(tx: Tx, tenantId: number, leadId: number, lead: { status: string | null; recallReason: string | null }, calledAt: Date, now: Date): Promise<boolean> {
  const open = await tx.task.findMany({
    where: {
      tenantId, leadId, type: "call", status: { in: ["created", "in_progress"] }, dueDate: { gt: now },
      OR: [{ createdAt: { gt: calledAt } }, { updatedAt: { gt: calledAt } }],
    },
    select: { title: true, setMembership: true },
  });
  return open.some((t) => isAgreedCall(t, lead));
}

/**
 * Nobody answered, in a stage where that moves nothing: the lead is not due today any more. When its step was that call, the
 * next date is the next open call, else the next workday; an agreed call that went unanswered is tried again the next workday
 * at the latest. The due calls stay open and move there too. Any other step (an offer we owe) stays the step and is due the
 * next workday. What lies ahead stands: a later date, a call agreed for later that day, a visit. `now` is when the call was made.
 * A parked lead gets here only while its date is not there yet, or while an agreed call is still ahead: then that call is its date.
 */
export async function retryUnanswered(tx: Tx, tenantId: number, leadId: number, now: Date): Promise<void> {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, tenantId, outcome: "open", convertedDealId: null }, select: { status: true, nextAction: true, nextDue: true, recallDate: true, recallReason: true },
  });
  if (!lead) return;
  const parked = lead.status === RECALL_STATUS;
  const open = await tx.task.findMany({
    where: { tenantId, leadId, type: { in: ["call", "meeting"] }, status: { in: ["created", "in_progress"] } },
    select: { id: true, title: true, type: true, dueDate: true, startsAt: true, setMembership: true }, orderBy: [{ dueDate: "asc" }, { id: "asc" }],
  });
  const today = budapestDay(now);
  const agreed = (t: OpenCall) => !isPlanned(t) || isAgreedCall(t, lead);
  // "Was this the result?" is a question for us, not a call to them.
  const calls = open.filter((t) => t.type === "call" && !t.title.startsWith(AUTO_OUTCOME_LABELS.confirmTaskTitle));
  const isDue = (t: (typeof open)[number]) => t.dueDate != null && budapestDay(t.dueDate) <= today && !(agreed(t) && t.dueDate > now);
  const due = calls.filter(isDue);
  const ahead = calls.find((t) => t.dueDate != null && !isDue(t));
  const retry = addWorkdays(now, 1);
  const wasTheCall = due.some((t) => lead.nextAction == null || isStep(t, lead.nextAction));
  const waitsForAhead = parked && ahead != null && isAgreedCall(ahead, lead);
  const useAhead = ahead != null && (waitsForAhead || ahead.dueDate! <= retry || (wasTheCall && !due.some(agreed)));
  const next = useAhead ? ahead.dueDate! : retry;
  if (due.length > 0) await tx.task.updateMany({ where: { tenantId, id: { in: due.map((t) => t.id) } }, data: { dueDate: next } });

  const at = parked ? lead.recallDate ?? lead.nextDue : lead.nextDue;
  if (at && budapestDay(at) > today) return;
  if (at && at > now && open.some((t) => t.type === "meeting" && t.startsAt?.getTime() === at.getTime())) return;
  if (waitsForAhead) return setNextCall(tx, tenantId, leadId, stepOf(ahead), next);
  await tx.lead.updateMany({
    where: { id: leadId, tenantId },
    data: {
      nextDue: next, ...(parked ? { recallDate: next } : {}),
      nextAction: useAhead && (wasTheCall || lead.nextAction == null) ? stepOf(ahead) : lead.nextAction ?? "Következő lépés megadása", // PROPOSAL copy
    },
  });
}

/** A visit got its date: in a stage that waits for that visit it is the next step, and an ordered job's call to arrange it is done. */
export async function visitBooked(leadId: number, tenantId: number, startsAt: Date, kind: string, now: Date = new Date()): Promise<void> {
  // PROPOSAL copy
  // Any open stage can wait for a visit: only an order (its job) and a booked demo (that demo) do not take the other kind.
  // It never takes the place of what comes before it: an offer we owe, a call they agreed to.
  const visit = kind === "job" ? "Helyszíni munka" : "Demó";
  const status = await asActor(SYSTEM, async (tx) => {
    await lockLead(tx, tenantId, leadId);
    const lead = await tx.lead.findFirst({ where: { id: leadId, tenantId, outcome: "open", convertedDealId: null }, select: { status: true, nextAction: true, nextDue: true } });
    // A demo never is an ordered job's visit, nor a job's visit the demo somebody waits for.
    if (!lead || (lead.status === "ordered" && kind !== "job") || (lead.status === "demo_booked" && kind === "job")) return null;
    if (lead.nextAction === OFFER_OWED && lead.nextDue && lead.nextDue < startsAt) return lead.status;
    const sooner = lead.status === "ordered" ? null : (await agreedAhead(tx, tenantId, leadId, now)).calls.find((c) => c.nextDue < startsAt);
    const step = sooner ?? { nextAction: lead.status === "discovery_booked" ? "Egyeztetés" : visit, nextDue: startsAt };
    await tx.lead.updateMany({
      where: { id: leadId, tenantId },
      data: {
        nextAction: step.nextAction, nextDue: step.nextDue,
        // A parked lead is read by its recall date; the reason goes along, or "unreachable" could close it on that day.
        ...(lead.status === RECALL_STATUS ? { recallDate: step.nextDue, recallReason: "timing" } : {}),
      },
    });
    return lead.status;
  });
  if (status === "ordered") await completeOpenLeadCallTasks(db, leadId, tenantId, now);
}

/**
 * "Demó megvolt" and the sign-off: the visit that was held is done, so no later booking can cancel it. Only the one the page
 * showed; without an id the latest. Never one from tomorrow on, and never a second one: that is not what the person said.
 */
async function closeHeldVisit(tx: Tx, tenantId: number, leadId: number, event: string, enteredAt: Date | null, now: Date, visitTaskId?: number): Promise<void> {
  if (event !== "demo_delivered" && event !== "work_completed") return;
  const job = event === "work_completed";
  const open = (await tx.task.findMany({
    where: { tenantId, leadId, type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { not: null } },
    select: { id: true, startsAt: true, bookingKind: true },
  })).filter((t) => (t.bookingKind === "job") === job && (!job || !enteredAt || t.startsAt! > enteredAt)) // a job's visit is one from after its order
    .map((t) => ({ id: t.id, at: t.startsAt!.getTime() }));
  const held = heldVisit(visitTaskId === undefined ? open : open.filter((t) => t.id === visitTaskId), now.getTime());
  if (held) await tx.task.updateMany({ where: { id: held.id, tenantId }, data: { status: "done", completedAt: now } });
}

/** The step of an offer we still have to make and send. */
export const OFFER_OWED = entryTasks("qualified", "call_qualified", new Date())[0].title;

const OFFER_STAGES = ["qualified", "offer_sent", "demo_booked", "demo_done"];

/**
 * "Ajánlatot kér" where that moves no stage: an offer is owed again, so it is a task and the lead's next step, due the next
 * workday. Before a demo the demo stays the next step. `call` may be an old one, logged or corrected now: an offer that went
 * out after it was the answer to it, so nothing is owed.
 */
async function oweOffer(tx: Tx, tenantId: number, leadId: number, lead: LeadRow, who: string, ownerId: number | null, now: Date, call: { occurredAt?: Date | null; supersedesInteractionId?: number | null }): Promise<void> {
  const calledAt = call.occurredAt
    ?? (call.supersedesInteractionId != null ? (await tx.interaction.findFirst({ where: { id: call.supersedesInteractionId, tenantId, leadId }, select: { occurredAt: true } }))?.occurredAt : null);
  if (calledAt && await tx.quote.findFirst({ where: { tenantId, leadId, status: { in: ["sent", "accepted"] }, sentAt: { gt: calledAt } }, select: { id: true } })) return;
  const [step] = entryTasks("qualified", "call_qualified", now);
  const open = { tenantId, leadId, status: { in: ["created", "in_progress"] }, title: { startsWith: step.title } };
  const { count } = await tx.task.updateMany({ where: open, data: { dueDate: step.dueDate } });
  if (count === 0) {
    await tx.task.create({
      data: {
        tenantId, leadId, companyId: lead.companyId, personId: lead.contact?.personId ?? null, assignedToId: ownerId,
        title: `${step.title}: ${who}`, type: step.type, category: "revenue_generating", status: "created", dueDate: step.dueDate, setMembership: [LIFECYCLE_TASK_TAG],
      },
    });
  }
  if (lead.status !== "demo_booked") await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { nextAction: step.title, nextDue: step.dueDate } });
}

/** Tag on every task the lifecycle creates, so a later stage move can retire them. */
export const LIFECYCLE_TASK_TAG = "w2_lifecycle";
const LEAD_CHANGED = "LEAD_CHANGED";
const LEAD_CHANGED_MSG = "A lead időközben változott, frissítsd az oldalt";
const isLeadChanged = (e: unknown) => e instanceof Error && e.message === LEAD_CHANGED;
/** Refuses a move from inside its transaction: everything rolls back and the person reads the message. */
class Refused extends Error {}
const AGREED_SINCE = "Ez után a hívás után már új időpontot egyeztettek az ügyféllel."; // PROPOSAL copy
const NO_OFFER_OUT = "Nincs kiküldött ajánlat, amit elfogadhatna. Előbb küldd el az ajánlatot."; // PROPOSAL copy

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
/** The open calls that are done with the offer: all but the agreed ones ahead. Planned ones are retired by the move itself. */
async function closeOtherCalls(tx: Tx, tenantId: number, leadId: number, keepIds: number[], now: Date): Promise<void> {
  await tx.task.updateMany({
    where: {
      tenantId, leadId, type: "call", status: { in: ["created", "in_progress"] }, id: { notIn: keepIds },
      OR: [{ setMembership: { equals: null } }, { NOT: { setMembership: { has: LIFECYCLE_TASK_TAG } } }],
    },
    data: { status: "done", completedAt: now },
  });
}

/** The lead before its tasks, everywhere: the sync and the checks on Ma lock in this order too, or two of us wait for each other. */
export const lockLead = (tx: Tx, tenantId: number, leadId: number) =>
  tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${tenantId} FOR UPDATE`;
const UNREACHED_EVENTS = ["call_no_answer", "attempts_exhausted"];

/**
 * Write ONE planned lifecycle move (W2): the lead columns, the append-only
 * lead_status_history row, and the tasks the move creates. Open lifecycle tasks
 * of the previous stage are cancelled on a real stage change. Creates TASKS
 * only: nothing here sends anything to the lead.
 */
export async function writeLeadTransition(
  tx: Tx,
  args: {
    leadId: number; tenantId: number; fromStatus: string | null; transition: LeadTransition; plan: TransitionPlan;
    companyId: number | null; personId: number | null; who: string;
    actorUserId: number | null; actorAgentId?: string | null; escalationUserId?: number | null; now: Date;
    /** Entering "ordered" or "won": the offer the person accepted by name; null = the question said there was none. */
    acceptQuoteId?: number | null;
    note?: string | null;
  },
): Promise<number[]> {
  const { leadId, tenantId, plan, now } = args;
  await stampActor(tx, { userId: args.actorUserId, agentId: args.actorAgentId });
  if (!plan.self) {
    await tx.task.updateMany({
      where: { tenantId, leadId, status: { in: ["created", "in_progress"] }, setMembership: { has: LIFECYCLE_TASK_TAG } },
      data: { status: "cancelled" },
    });
  }
  // Guard on the stage we planned from: a double submit or a concurrent move
  // finds 0 rows and rolls the whole move back instead of logging it twice.
  const { count } = await tx.lead.updateMany({ where: { id: leadId, tenantId, status: args.fromStatus }, data: plan.data });
  if (count === 0) throw new Error(LEAD_CHANGED);
  // A person moved it, or it closed or reopened: an unanswered "close it?" is about an older state.
  // Not a call nobody answered: that says nothing about the no.
  if (!plan.self && !UNREACHED_EVENTS.includes(args.transition.event) && (args.actorUserId != null || args.fromStatus === "lost" || CLOSED_STAGES.includes(plan.data.status))) await withdrawProposals(tx, tenantId, leadId);
  await tx.leadStatusHistory.create({
    data: {
      tenantId, leadId, fromStatus: args.fromStatus, toStatus: plan.data.status, event: args.transition.event,
      actorUserId: args.actorUserId, actorAgentId: args.actorAgentId ?? null, note: args.note ?? null, at: now,
    },
  });
  if (!plan.self) await acceptOfferWithLead(tx, tenantId, leadId, args.fromStatus, plan.data.status, now, args.acceptQuoteId);
  const ids: number[] = [];
  for (const t of plan.tasks) {
    const task = await tx.task.create({
      data: {
        tenantId, leadId, companyId: args.companyId, personId: args.personId,
        assignedToId: t.escalate ? (args.escalationUserId ?? plan.data.assignedToId) : plan.data.assignedToId,
        title: `${t.title}: ${args.who}`, type: t.type, category: "revenue_generating",
        status: "created", dueDate: t.dueDate, setMembership: [LIFECYCLE_TASK_TAG],
      },
      select: { id: true },
    });
    ids.push(task.id);
  }
  return ids;
}

/**
 * The ONE place a lead's offer is accepted, in the transaction that orders or wins the lead: both happen or neither, so two
 * clicks at once cannot leave one without the other. A job is not ordered on an offer nobody was given, and "Nyert" by hand
 * accepts one only from a stage that waits for their yes.
 */
async function acceptOfferWithLead(tx: Tx, tenantId: number, leadId: number, from: string | null, stage: string, now: Date, quoteId?: number | null): Promise<void> {
  if ((stage !== "ordered" && stage !== "won") || !winAccepts(from)) return;
  const { count, out } = await jobOffers(tx, tenantId, leadId, await jobStart(tx, tenantId, leadId), from === "ordered");
  // Another offer went out, or was accepted, since the button was drawn; or the named one was refused meanwhile.
  if (quoteId !== undefined && (out || stage === "won") && (out?.id ?? null) !== quoteId) throw new Error(LEAD_CHANGED);
  if (!out) {
    // No offer in the CRM at all (made elsewhere, before this rule) is let through; settleOrder says so.
    if (stage === "ordered" && (count > 0 || quoteId != null)) throw new Refused(NO_OFFER_OUT);
    return;
  }
  // Already accepted on this order: nothing to do. Marked so by hand on the Ajánlatok page: this is when they really said yes.
  if (out.status === "sent" || from !== "ordered") {
    const { count: claimed } = await tx.quote.updateMany({ where: { id: out.id, tenantId, status: out.status }, data: { status: "accepted", acceptedAt: now } });
    if (claimed === 0) throw new Error(LEAD_CHANGED);
  }
  // What they said yes to is what they buy: it picks the visit or no visit, and the deal's pipeline.
  const offerType = OFFER_TYPE_BY_TEMPLATE[out.template as OfferTemplate];
  if (offerType) await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { offerType } });
}

/** After an order is committed, whichever path made it: its Megrendelő. Never throws; returns what to tell the person. */
export async function settleOrder(leadId: number, stage: string, ctx: LeadCtx): Promise<string | null> {
  if (stage !== "ordered" && stage !== "won") return null;
  let problem: string | null;
  try {
    // Dynamic: documents/service imports this module.
    const { ensureOrderDocument } = await import("@/lib/documents/service");
    problem = await ensureOrderDocument(leadId, stage, ctx);
  } catch (err) {
    reportError("leads.settleOrder", err, { leadId });
    problem = "unexpected error";
  }
  return problem ? `Saved, but the order form was not made: ${problem}` : null;
}

function leadWho(lead: LeadRow, leadId: number): string {
  const p = lead.contact?.person;
  return p ? `${p.lastName} ${p.firstName}`.trim() : lead.company?.name ?? `Lead #${leadId}`;
}

/** Input a stage move may carry (board prompt, API, automations). */
export interface ChangeLeadStatusOpts extends Omit<TransitionInput, "tasks" | "attempts"> {
  fireAutomations?: boolean;
  /** Automation action types this move must not run (lib/automations/types skipActionTypes). */
  skipAutomationActions?: readonly string[];
  /** Which table event this is; omitted = the first row from the current stage to the target. */
  event?: string;
  /** Entering "ordered" or "won": the offer the person accepted by name; without it the one that went out last, null = none was shown. */
  acceptQuoteId?: number | null;
  /** "Demó megvolt" and the sign-off: the visit the page showed as held. */
  visitTaskId?: number;
  /** Written in the same transaction, before the move: both happen or neither. What it throws comes back to the caller. */
  first?: (tx: Tx) => Promise<void>;
  /** The move only follows an offer that went out: a call they agreed to for later is not done by it. */
  keepAgreed?: boolean;
  /** "Eredmény: Nyert" on a lead before "ordered": allowed, and logged as order_won. */
  wonByHand?: boolean;
  /** Why, in the person's words. A person who opens a lost one again has to say it. */
  note?: string | null;
}

/**
 * Move a lead to another column (W2). Only moves in the tenant's transition
 * table are allowed, and an open lead never leaves without owner + next action +
 * next due. Logs lead_status_history, stamps status_entered_at, creates the
 * stage's tasks. Fires lead_status_changed automations.
 */
export async function changeLeadStatus(
  leadId: number,
  newStatus: string,
  ctx: LeadCtx,
  opts: ChangeLeadStatusOpts = {},
): Promise<Result<{ changed: boolean; warning?: string }>> {
  const statuses = await getLeadStatuses(ctx.tenantId);
  if (!statuses.some((s) => s.key === newStatus)) return { error: "Ismeretlen státusz" };

  const before = await loadLead(leadId, ctx.tenantId);
  if (!before) return { error: "Lead nem található" };
  if (before.status === newStatus && !opts.event) return { success: true, changed: false };

  const from = before.status ?? "new";
  const table = await getLeadTransitions(ctx.tenantId);
  const transition = opts.event
    ? findTransition(table, from, opts.event)
    // A person who takes it out of "lost" opens it again: never logged as a message from the customer.
    : (from === "lost" && ctx.actor === "user" ? transitionsBetween(table, from, newStatus).find((t) => t.event === "lead_reopened") : null)
      ?? transitionsBetween(table, from, newStatus)[0]
      // Closed by hand as won before "ordered": still a real, logged move, or the lead stays in its old stage for good.
      ?? (opts.wonByHand && newStatus === "won" && from !== "lost" ? { from, event: "order_won", to: "won", action: null } : null);
  if (!transition || transition.to !== newStatus) {
    return { error: `Nem engedélyezett lépés: ${leadStatusLabel(before.status, statuses)} → ${leadStatusLabel(newStatus, statuses)}` };
  }
  const note = opts.note?.trim().slice(0, LOST_NOTE_MAX) || null;
  if (from === "lost" && ctx.actor === "user" && !note) return { error: "Say why it opens again" };
  // What is won decides the deal's pipeline, so the offer is read before the deal is made; accepting it re-checks that it is still this one.
  const won = newStatus === "won" ? (await jobOffers(db, ctx.tenantId, leadId, await jobStart(db, ctx.tenantId, leadId), from === "ordered")).out : null;
  const wonOffer = won && (winAccepts(from) || won.status === "accepted") ? won : null;
  // "Ajánlat kiküldve" means one really went out: only "Elküldtem" and "Küldés e-mailben" get here, and both mark the offer first.
  if (newStatus === "offer_sent" && from !== "offer_sent"
    && !(await db.quote.findFirst({
      where: { tenantId: ctx.tenantId, leadId, status: { in: ["sent", "accepted"] }, ...sinceJob(await jobStart(db, ctx.tenantId, leadId)) }, select: { id: true },
    }))) {
    return { error: "Előbb küldd el az ajánlatot: a lead lapján „Elküldtem” vagy „Küldés e-mailben”." }; // PROPOSAL copy
  }
  if (opts.ownerId != null) {
    const user = await db.user.findFirst({ where: { id: opts.ownerId, ...worksInTenant(ctx.tenantId) }, select: { id: true } });
    if (!user) return { error: "Felhasználó nem található" };
  }
  if (opts.lostReason != null && !isLostReason(opts.lostReason)) return { error: "Ismeretlen elvesztési ok" };

  const now = new Date();
  const plan = planTransition(before, transition, {
    ownerId: opts.ownerId, nextAction: opts.nextAction, nextDue: opts.nextDue, offerType: opts.offerType,
    lostReason: opts.lostReason, lostNote: opts.lostNote, recallReason: opts.recallReason, recallDate: opts.recallDate,
  }, now);
  if ("error" in plan) return plan;

  const escalationUserId = plan.tasks.some((t) => t.escalate) ? await resolveDemoHost(ctx.tenantId, "aron") : null;
  const move = async (tx: Tx) => {
    await lockLead(tx, ctx.tenantId, leadId);
    await opts.first?.(tx);
    await closeHeldVisit(tx, ctx.tenantId, leadId, transition.event, before.statusEnteredAt, now, opts.visitTaskId);
    // Moving the card is acting on the lead: its open callback task is done.
    // EXCEPT into `recall`, which IS "call this back later".
    // Sending an offer is not that call: one they agreed to for later stands, and comes first when it is before our follow-up.
    const agreed = newStatus === "offer_sent" || opts.keepAgreed ? await agreedAhead(tx, ctx.tenantId, leadId, now) : null;
    if (agreed && agreed.calls.length > 0) await closeOtherCalls(tx, ctx.tenantId, leadId, agreed.calls.map((c) => c.id), now);
    else if (newStatus !== RECALL_STATUS) await completeOpenLeadCallTasks(tx, leadId, ctx.tenantId, now, { keepLifecycle: true });
    const first = agreed && newStatus === "offer_sent" && plan.data.nextDue ? agreed.before(plan.data.nextDue) : null;
    await writeLeadTransition(tx, {
      leadId, tenantId: ctx.tenantId, fromStatus: before.status, transition,
      plan: first ? { ...plan, data: { ...plan.data, nextAction: first.nextAction, nextDue: first.nextDue } } : plan,
      companyId: before.companyId, personId: before.contact?.personId ?? null, who: leadWho(before, leadId),
      actorUserId: ctx.userId, actorAgentId: ctx.actorAgentId, escalationUserId, now, note, acceptQuoteId: opts.acceptQuoteId === undefined ? wonOffer?.id : opts.acceptQuoteId,
    });
  };
  try {
    if (newStatus === "won") {
      // Won = the deal door (Áron, 2026-11-10): the Deal and the move commit in
      // ONE transaction, so a lead is never won without its deal or converted
      // but stuck in its old stage.
      const conv = await convertLeadToDeal(leadId, ctx, move, wonOffer ? OFFER_TYPE_BY_TEMPLATE[wonOffer.template as OfferTemplate] : undefined);
      if ("error" in conv) return conv;
    } else {
      await db.$transaction(move, { timeout: 15_000 });
    }
  } catch (e) {
    if (isLeadChanged(e) && newStatus === "won") {
      // Double submit: the other request already won it, so this click succeeded too.
      const now2 = await db.lead.findFirst({ where: { id: leadId, tenantId: ctx.tenantId }, select: { status: true, convertedDealId: true } });
      if (now2?.status === "won" && now2.convertedDealId) return { success: true, changed: false };
    }
    if (isLeadChanged(e)) return { error: LEAD_CHANGED_MSG };
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
  audit("lead", leadId, "update",
    { status: before.status, statusLabel: leadStatusLabel(before.status, statuses), nextAction: before.nextAction },
    { status: newStatus, statusLabel: leadStatusLabel(newStatus, statuses), event: transition.event, nextAction: plan.data.nextAction },
    auditOpts(ctx));

  const warning = plan.self ? null : won && !wonOffer
    ? `Won, but the sent offer (${offerLabel(won)}) is not accepted, so no order form was made.`
    : await settleOrder(leadId, newStatus, ctx);
  if (opts.fireAutomations !== false && !plan.self) {
    await runAutomations({
      type: "lead_status_changed",
      tenantId: ctx.tenantId,
      leadId,
      companyId: before.companyId,
      personId: before.contact?.personId ?? null,
      companyName: before.company?.name ?? null,
      toStatus: newStatus,
      fields: eventFields(before, { status: newStatus }),
      skipActionTypes: opts.skipAutomationActions,
    });
  }
  return { success: true, changed: true, ...(warning ? { warning } : {}) };
}

/** Set the lead's responsible user (null = unassigned). */
export async function assignLead(
  leadId: number,
  assignedToId: number | null,
  ctx: LeadCtx,
): Promise<Result> {
  const before = await loadLead(leadId, ctx.tenantId);
  if (!before) return { error: "Lead nem található" };
  if (assignedToId != null) {
    const user = await db.user.findFirst({ where: { id: assignedToId, ...worksInTenant(ctx.tenantId) }, select: { id: true } });
    if (!user) return { error: "Felhasználó nem található" };
  }
  if (before.assignedToId === assignedToId) return { success: true };
  await asActor(whoIs(ctx), (tx) => tx.lead.updateMany({ where: { id: leadId, tenantId: ctx.tenantId }, data: { assignedToId } }));
  audit("lead", leadId, "update", { assignedToId: before.assignedToId }, { assignedToId }, auditOpts(ctx));
  return { success: true };
}

/**
 * Convert a lead into a Deal in the default pipeline (first stage). Stamps
 * convertedDealId/convertedAt atomically (the conditional updateMany is the
 * double-submit guard). The lead entity is kept for history, never duplicated.
 */
export async function convertLeadToDeal(
  leadId: number,
  ctx: LeadCtx,
  /** Runs inside the SAME transaction after the claim (the won stage move), so both commit or neither. */
  andThen?: (tx: Tx) => Promise<void>,
  /** What the accepted offer sells; without it what the lead says. */
  offerType?: OfferType,
): Promise<Result<{ dealId: number }>> {
  const { tenantId } = ctx;
  const found = withMain(await db.lead.findFirst({
    where: { id: leadId, tenantId },
    include: { company: { select: { id: true, name: true } }, people: MAIN_PERSON, contact: { select: { personId: true } } },
  }));
  if (!found) return { error: "Lead nem található" };
  const lead = offerType ? { ...found, offerType } : found;
  if (lead.convertedDealId) {
    if (andThen) await db.$transaction((tx) => andThen(tx));
    return { success: true, dealId: lead.convertedDealId };
  }
  if (!lead.companyId || !lead.company) return { error: "A leadhez nincs cég társítva" };

  // A machine sale goes to the tenant's "Gépeladás" pipeline when one is configured
  // (scripts/seed-machine-sales.mjs); otherwise, and for scan jobs, the default pipeline.
  const machineId = isMachineSale(lead)
    ? machinePipelineIdFrom((await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }))?.settings)
    : null;
  const stagesFirst = { stages: { orderBy: { position: "asc" as const }, take: 1 } };
  const pipeline =
    (machineId != null
      ? await db.pipeline.findFirst({ where: { id: machineId, tenantId, isArchived: false }, include: stagesFirst })
      : null) ??
    (await db.pipeline.findFirst({ where: { tenantId, isArchived: false }, orderBy: { position: "asc" }, include: stagesFirst }));
  if (!pipeline) return { error: "Nincs pipeline: hozz létre egyet előbb" };
  const firstStage = pipeline.stages[0];
  if (!firstStage) return { error: "A pipeline-nak nincs egyetlen szakasza sem: előbb hozz létre egyet" };

  const companyId = lead.companyId;
  const title = lead.serviceInterest?.trim() || `${lead.company.name}: érdeklődés`;
  let dealId: number;
  try {
    dealId = await db.$transaction(async (tx) => {
      await stampActor(tx, whoIs(ctx));
      const maxPos = await tx.deal.aggregate({ where: { tenantId, stageId: firstStage.id }, _max: { position: true } });
      const deal = await tx.deal.create({
        data: {
          tenantId, title, companyId,
          personId: lead.contact?.personId ?? null,
          assignedToId: lead.assignedToId,
          pipelineId: pipeline.id, stageId: firstStage.id,
          value: lead.estimatedValue ?? null, currency: "HUF",
          // W2: what was sold travels with the deal (no Deal column for it).
          customFields: {
            fromLeadId: leadId, saleKind: isMachineSale(lead) ? "machine" : "scan",
            ...(lead.offerType ? { offerType: lead.offerType } : {}),
          },
          position: (maxPos._max.position ?? -1) + 1,
          stageEnteredAt: new Date(),
        },
        select: { id: true },
      });
      const claim = await tx.lead.updateMany({
        where: { id: leadId, tenantId, convertedDealId: null },
        data: { convertedDealId: deal.id, convertedAt: new Date() },
      });
      if (claim.count === 0) throw new Error("LEAD_ALREADY_CONVERTED");
      if (andThen) await andThen(tx);
      return deal.id;
    });
  } catch (e) {
    if (e instanceof Error && e.message === "LEAD_ALREADY_CONVERTED") {
      // Lost a concurrent claim: the other request converted it. Idempotent for a plain
      // conversion; a won move rolled back with it, so the caller retries on fresh state.
      if (andThen) throw new Error(LEAD_CHANGED);
      const again = await db.lead.findFirst({ where: { id: leadId, tenantId }, select: { convertedDealId: true } });
      if (again?.convertedDealId) return { success: true, dealId: again.convertedDealId };
      return { error: "A lead már át lett alakítva deallé" };
    }
    throw e;
  }
  audit("deal", dealId, "create", null, { title, fromLeadId: leadId }, auditOpts(ctx));
  audit("lead", leadId, "update", { convertedDealId: null }, { convertedDealId: dealId }, auditOpts(ctx));
  return { success: true, dealId };
}

/**
 * open | won | lost. `won` is the only door into the deal pipeline — it runs the
 * conversion; won/lost leads leave the active board. `open` re-opens a lost lead
 * (a converted one can't be re-opened: the deal is the tracker now).
 */
export async function setLeadOutcome(
  leadId: number,
  outcome: LeadOutcome,
  ctx: LeadCtx,
  /** Lost: the reason. Open again: why. */
  lostReason?: string | null,
  /** won: the offer the confirm named; refused when another one is out by now (null = it named none). */
  acceptQuoteId?: number | null,
): Promise<Result<{ dealId?: number; warning?: string }>> {
  if (!LEAD_OUTCOMES.includes(outcome)) return { error: "Ismeretlen kimenetel" };
  const before = await loadLead(leadId, ctx.tenantId);
  if (!before) return { error: "Lead nem található" };

  // A reason is MANDATORY on lost (Péter, 2026-09-07). The typed text is a
  // reason key or a Hungarian label (LOST_REASON_LABEL); any other text is the
  // note under "other". With no text, an already-lost lead keeps its stored
  // code AND note: passing the bare stored "other" without its note made every
  // second close fail ("Ehhez az okhoz megjegyzés kötelező", Áron 2026-11-09).
  let code: LostReason | null = null;
  let note: string | null = null;
  if (outcome === "lost") {
    const typed = lostReason?.trim().slice(0, LOST_REASON_MAX) || null;
    if (typed) {
      const matched = matchLostReason(typed);
      code = matched ?? "other";
      note = matched ? null : typed;
    } else if (before.outcome === "lost" && before.lostReason) {
      // Only an already-lost lead reuses its reason; a legacy free-text reason is other + note.
      const stored = matchLostReason(before.lostReason);
      code = stored ?? "other";
      note = stored ? (before.lostNote ?? null) : before.lostReason.trim();
    }
    if (!code) return { error: "Válaszd ki, miért veszett el a lead" };
    if (code === "other" && (note ?? "").length < LOST_REASON_MIN) {
      return { error: "Egyéb okhoz írd le röviden, mi történt (min. 3 karakter)" };
    }
  }

  // W2: lost is a stage. Closing / reopening goes through the transition table
  // (lead_lost / lead_reopened rows), so it is logged with a reason code.
  if (outcome === "lost" && before.status !== "lost") {
    const r = await changeLeadStatus(leadId, "lost", ctx, { event: "lead_lost", lostReason: code, lostNote: note });
    return "error" in r ? r : { success: true };
  }
  // They said yes and work follows from it: that is not undone by opening it again (V2 spec-changes, pick 3).
  if (outcome === "open" && before.status === "won") return { error: "An accepted one does not open again. Start a new opportunity" };
  if (outcome === "open" && before.status === "lost") {
    if (before.convertedDealId) return { error: "Deallé alakított lead nem nyitható újra" };
    const r = await changeLeadStatus(leadId, "new", ctx, { event: "lead_reopened", note: lostReason });
    return "error" in r ? r : { success: true };
  }

  if (outcome === "won" && before.status !== "won") {
    const r = await changeLeadStatus(leadId, "won", ctx, { wonByHand: true, acceptQuoteId });
    if ("error" in r) return r;
    const after = await db.lead.findFirst({ where: { id: leadId, tenantId: ctx.tenantId }, select: { convertedDealId: true } });
    return { success: true, dealId: after?.convertedDealId ?? undefined, ...(r.warning ? { warning: r.warning } : {}) };
  }

  let dealId: number | undefined;
  if (outcome === "won") {
    const conv = await convertLeadToDeal(leadId, ctx);
    if ("error" in conv) return conv;
    dealId = conv.dealId;
  }
  if (outcome === "open" && before.convertedDealId) {
    return { error: "Deallé alakított lead nem nyitható újra" };
  }

  // Already-lost lead: only its reason changes.
  const data: Prisma.LeadUpdateManyMutationInput = {
    outcome,
    closedAt: outcome === "open" ? null : new Date(),
    ...(outcome === "lost" ? { lostReason: code, lostNote: note } : {}),
  };
  if (before.outcome !== outcome || outcome === "lost") {
    await asActor(whoIs(ctx), (tx) => tx.lead.updateMany({ where: { id: leadId, tenantId: ctx.tenantId }, data }));
    audit("lead", leadId, "update",
      { outcome: before.outcome, lostReason: before.lostReason },
      { outcome, lostReason: data.lostReason ?? before.lostReason },
      auditOpts(ctx));
  }
  return { success: true, dealId };
}

/**
 * Setter tab — merge free-text qualification answers onto the lead. The ONE write
 * path (UI action + PATCH /api/leads/:id both land here).
 *
 * Merge, not replace: a surface showing only some questions must not wipe the
 * rest. Every slug the caller SUBMITTED is authoritative, so submitting a blank
 * clears that one answer. Unknown slugs are rejected — a typo'd key would sit in
 * the JSON forever, invisible because no question renders it.
 */
export async function setLeadQualification(
  leadId: number,
  answers: Record<string, string>,
  ctx: LeadCtx,
): Promise<Result> {
  const lead = await db.lead.findFirst({
    where: { id: leadId, tenantId: ctx.tenantId },
    select: { qualification: true, answerSources: true, tier: true },
  });
  if (!lead) return { error: "Lead nem található" };

  const questions = await getQualificationQuestions(ctx.tenantId);
  const parsed = parseAnswers(answers, questions);
  if ("error" in parsed) return { error: parsed.error };

  const before = answersFrom(lead.qualification);
  // Submitted-but-blank clears that slug, so every submitted key is passed
  // through (parseAnswers drops the blanks, withAnswers needs to see them).
  const submitted: Record<string, string> = {};
  for (const slug of Object.keys(answers)) submitted[slug] = parsed[slug] ?? "";

  // The setter layer, written WITHOUT touching what the form said. An answer
  // the setter gives outranks the form answer for tier purposes; the form
  // answer stays visible on the lead with its own timestamp.
  const beforeSources = answerSourcesFrom(lead.answerSources);
  const sources = withAnswers(beforeSources, "setter", submitted);
  // Answers recorded before this column existed have no origin. They are still
  // the lead's answers, so they stay in the effective map.
  //
  // Computed from the PRE-write state, and never for a slug this call submitted.
  // Reading it off the post-write sources instead re-classified the setter's own
  // answer as legacy the moment they blanked it: the value survived in
  // `qualification` and then reappeared on the lead under "forrás ismeretlen".
  // It also made a legacy answer undeletable, and silently so — both comparisons
  // below matched, so the action returned success having written nothing.
  // (Vanda, #113.)
  const legacy = legacyAnswers(beforeSources, before);
  for (const slug of Object.keys(submitted)) delete legacy[slug];
  const merged: Record<string, string> = { ...legacy, ...effectiveAnswers(sources) };

  // Both are compared: a setter who confirms the form's answer word for word
  // changes no effective answer but DOES add a call-sourced record, and the
  // lead page exists to show that it was confirmed on the phone.
  if (
    JSON.stringify(before) === JSON.stringify(merged) &&
    JSON.stringify(beforeSources) === JSON.stringify(sources)
  ) {
    return { success: true };
  }

  // The tier is derived, so it is recomputed HERE — the one write path for
  // setter answers (panel + PATCH /api/leads/:id both land here). Never stored
  // stale, never entered by hand.
  //
  // computeTier can return null ("not yet placeable" — see its final branch).
  // A setter saving one answer must not null out a tier a PREVIOUS answer
  // already placed the lead into, so an unplaced result falls back to the
  // lead's current tier rather than clearing it.
  const tier = computeTier(merged) ?? lead.tier;

  await asActor(whoIs(ctx), (tx) => tx.lead.updateMany({
    where: { id: leadId, tenantId: ctx.tenantId },
    data: { qualification: merged, answerSources: sources as Prisma.InputJsonValue, tier },
  }));
  audit("lead", leadId, "update",
    { qualification: before, tier: lead.tier, answerSources: beforeSources },
    { qualification: merged, tier, answerSources: sources },
    auditOpts(ctx));
  return { success: true };
}

export interface LogCallResult {
  interactionId: number;
  status: string | null;
  outcome: LeadOutcome;
  taskId: number | null;
  bookingTaskId: number | null;
  /**
   * Collisions the new booking makes in its host's calendar. FLAGGED only —
   * the booking is written either way; a human decides what moves (Péter's rule).
   * `movable` names the lower-priority side.
   */
  bookingConflicts: BookingConflictInfo[];
  /** An app logged a no: the lead is still open and a person is asked to close it. */
  proposed?: "lost";
  /** Saved, but something the person should know (an order without its document). */
  warning?: string;
}

export interface BookingConflictInfo {
  taskId: number;
  title: string;
  startsAt: string;
  overlapMinutes: number;
  movable: "new" | "existing";
}

/**
 * "Hívás eredménye": one append-only Interaction (call/outbound, outcome key,
 * mandatory note) linked to the lead + its person/company, then the transition
 * planCallOutcome decides (stage advance / recall + callback task / lost /
 * demo column). Rejects on a closed lead. Raw input is validated HERE (Zod) so
 * the UI and the API share the same gate.
 */
export async function logLeadCallOutcome(
  leadId: number,
  rawInput: unknown,
  ctx: LeadCtx,
): Promise<Result<LogCallResult> | { error: string; issues: Record<string, string[] | undefined> }> {
  const parsed = callOutcomeSchema.safeParse(rawInput);
  if (!parsed.success) {
    const flat = parsed.error.flatten();
    const first = Object.values(flat.fieldErrors).flat().find(Boolean) ?? flat.formErrors[0];
    return { error: first ?? "Érvénytelen adat", issues: flat.fieldErrors };
  }
  const input = parsed.data;
  const now = new Date();
  const bIssue = bookingIssue(input, ctx.actor, now);
  if (bIssue) return { error: bIssue.message, issues: { [bIssue.path]: [bIssue.message] } };

  // A few minutes are allowed: the form knows only minutes, and it takes time to write the note. The note of an older call may
  // name a date that has passed since: that call is late, so it is kept and shows as late.
  if (input.outcome === "callback_requested" && input.callbackAt && input.callbackAt.getTime() < (input.occurredAt ?? now).getTime() - 5 * 60_000) {
    const message = "A hívás időpontja a jövőben legyen.";
    return { error: message, issues: { callbackAt: [message] } };
  }

  const lead = await loadLead(leadId, ctx.tenantId);
  if (!lead) return { error: "Lead nem található" };
  // A converted (won) lead is tracked on its deal. A LOST lead may still log a
  // call (Áron 2026-11-09: "hívás eredménye lezártnál nem nyílik meg"): the call
  // is recorded, the stage does not move (reopen first to work it again).
  if (lead.convertedDealId || lead.outcome === "won") {
    return { error: "A lead már lezárt: előbb nyisd újra" };
  }
  const logOnly = lead.outcome !== "open";
  if (logOnly && (input.outcome === "callback_requested" || input.outcome === "meeting_booked")) {
    // A callback or a booking needs a working lead: refuse, so a human reopens it
    // (the auto-apply paths turn this error into a confirm task, nothing is lost).
    return { error: "A lead lezárt: visszahíváshoz vagy foglaláshoz előbb nyisd újra", issues: {} };
  }
  // The row this one supersedes must be THIS lead's, in THIS tenant. Both
  // current callers check it too, but the guard belongs here: the FK only
  // proves the id exists somewhere, so without this a caller could point a
  // correction at another tenant's interaction and read its id back.
  let corrected: { outcome: string | null; occurredAt: Date; createdAt: Date } | null = null;
  if (input.supersedesInteractionId != null) {
    const target = await db.interaction.findFirst({
      where: { id: input.supersedesInteractionId, tenantId: ctx.tenantId, leadId },
      select: { outcome: true, occurredAt: true, createdAt: true },
    });
    if (!target) return { error: "A felülírt interakció nem ehhez a leadhez tartozik" };
    corrected = target;
  }
  /** When the call was made: a correction, or a transcript read later, says nothing about what was agreed since. */
  const calledAt = input.occurredAt ?? corrected?.occurredAt ?? now;
  if (input.assignedToId != null) {
    const user = await db.user.findFirst({ where: { id: input.assignedToId, ...worksInTenant(ctx.tenantId) }, select: { id: true } });
    if (!user) return { error: "Felhasználó nem található" };
  }

  // An unknown script key is a 400, never a silent write: the whole point of
  // the variant is that its calls can be counted, and a typo'd key becomes a
  // statistics bucket nobody is looking at. Same rule as a qualification slug.
  if (input.scriptVariant) {
    const variants = await getScriptVariants(ctx.tenantId);
    if (!variants.some((v) => v.key === input.scriptVariant)) {
      return { error: `Ismeretlen szkriptváltozat: ${input.scriptVariant}` };
    }
  }

  // Booked in the drawer: the call is logged against that meeting task (this lead, this tenant), and its host
  // owns the lead; no second task is created (plan.bookingAt stays empty).
  let existingBookingHostId: number | null = null;
  let existingBookingStart: Date | null = null;
  if (input.existingBookingTaskId != null) {
    if (input.outcome !== "meeting_booked" || input.bookingAt) return { error: "A meglévő foglalás csak időpont nélküli foglalt meetinggel adható meg", issues: {} };
    const booked = await db.task.findFirst({
      // Live meetings only: a done or cancelled one cannot carry a new booked call.
      where: { id: input.existingBookingTaskId, tenantId: ctx.tenantId, leadId, type: "meeting", status: { notIn: ["done", "cancelled"] } },
      select: { assignedToId: true, startsAt: true, dueDate: true },
    });
    if (!booked) return { error: "A foglalás nem ehhez a leadhez tartozik" };
    existingBookingHostId = booked.assignedToId;
    existingBookingStart = booked.startsAt ?? booked.dueDate;
  }

  // The demo lands on the HOST's calendar (finding 3), not the logger's.
  let bookingHostId: number | null = null;
  if (input.bookingAt) {
    // The schema guarantees demoWith with a booking (meeting_booked requires it).
    if (!input.demoWith) return { error: "Add meg, kivel lesz a demó (Áron / Péter)" };
    bookingHostId = await resolveDemoHost(ctx.tenantId, input.demoWith);
    if (bookingHostId == null) {
      return { error: "Nincs beállítva, ki tartja a demót (tenants.settings.demoHosts)" };
    }
  }

  const table = await getLeadTransitions(ctx.tenantId);
  const ahead = input.outcome === "no_answer" && !logOnly ? await callsStillAhead(ctx.tenantId, leadId, lead, calledAt, now) : [];
  // Parked, and its date had come when they were called: that was the call it waited for. Given up on twice, the morning job closes it.
  const recallAt = lead.recallDate ?? lead.nextDue;
  const recallMissed = input.outcome === "no_answer" && !logOnly && lead.status === RECALL_STATUS && recallAt != null && recallAt <= calledAt && ahead.length === 0
    && (lead.assignedToId ?? ctx.userId) != null; // the chase needs an owner
  const givenUp = recallMissed && lead.recallReason === "unreachable"
    && await db.leadStatusHistory.count({ where: { tenantId: ctx.tenantId, leadId, event: "attempts_exhausted" } }) >= 2;
  const callPlan = planCallOutcome(input, { ...lead, recallMissed: recallMissed && !givenUp }, table, now, ahead[0] ? { title: stepOf(ahead[0]), dueDate: ahead[0].dueDate! } : null);
  // The same missed call, corrected in its words only: it is counted already.
  if (input.outcome === "no_answer" && corrected?.outcome === "no_answer") callPlan.transition = null;
  // Lost lead: the call is recorded, the stage, tasks and next action stay as they are.
  if (logOnly) callPlan.transition = null;
  const personId = lead.contact?.personId ?? null;
  const who = leadWho(lead, leadId);
  // meeting_booked: whoever holds the meeting owns the lead (was demo_aron / demo_peter).
  if (input.outcome === "meeting_booked" && input.existingBookingTaskId != null) {
    if (existingBookingHostId != null) callPlan.input.ownerId = existingBookingHostId;
    // The meeting is booked already: the next step is that meeting, not "arrange a time" in 3 workdays.
    if (existingBookingStart) {
      callPlan.input.nextAction = lead.status === "offer_sent" ? "Demó" : "Egyeztetés";
      callPlan.input.nextDue = existingBookingStart;
    }
  } else if (input.outcome === "meeting_booked" && input.demoWith) {
    callPlan.input.ownerId = bookingHostId ?? await resolveDemoHost(ctx.tenantId, input.demoWith);
  }
  // An open lead cannot move without an owner: one that has none gets the person who called.
  const newOwner = !logOnly && lead.assignedToId == null ? callPlan.input.ownerId ?? ctx.userId : null;
  if (newOwner != null) callPlan.input.ownerId = newOwner;
  let transitionPlan: TransitionPlan | null = null;
  if (callPlan.transition) {
    const planned = planTransition(lead, callPlan.transition, callPlan.input, now);
    if ("error" in planned) return { error: planned.error, issues: {} };
    transitionPlan = planned;
  }
  // An app may log the no, but only a person closes the lead: it asks instead (proposals.ts).
  let asks: LostReason | null = null;
  let asksNote: string | null = null;
  if (ctx.actor === "agent" && transitionPlan?.data.outcome === "lost") {
    asks = matchLostReason(transitionPlan.data.lostReason) ?? "other";
    asksNote = transitionPlan.data.lostNote ?? null;
    callPlan.transition = null;
    transitionPlan = null;
  }
  const plan = {
    status: transitionPlan && !transitionPlan.self ? transitionPlan.data.status : null,
    lost: transitionPlan?.data.outcome === "lost" ? { lostReason: transitionPlan.data.lostReason ?? "other" } : null,
    callbackAt: callPlan.callbackAt, bookingAt: callPlan.bookingAt, bookingKind: callPlan.bookingKind,
  };
  const escalationUserId = transitionPlan?.tasks.some((t) => t.escalate) ? await resolveDemoHost(ctx.tenantId, "aron") : null;

  let txResult;
  try { txResult = await db.$transaction(async (tx) => {
    await stampActor(tx, whoIs(ctx));
    await lockLead(tx, ctx.tenantId, leadId);
    // /api/calls/result turns this into a question for a person, with the words of the call.
    if (ctx.actor === "agent" && input.outcome !== "no_answer" && calledAt < now && await agreedSince(tx, ctx.tenantId, leadId, lead, calledAt, now)) throw new Refused(AGREED_SINCE);
    const interaction = await tx.interaction.create({
      data: {
        tenantId: ctx.tenantId, leadId, companyId: lead.companyId, personId, userId: ctx.userId,
        type: "call", direction: "outbound", outcome: input.outcome, notes: input.note,
        callType: input.callType ?? null,
        occurredAt: input.occurredAt ?? now,
        scriptVariant: input.scriptVariant ?? null,
        technologyWord: input.technologyWord ?? null,
        campaign: lead.campaign,
        transcript: input.transcript ?? null,
        autoConfidence: input.autoConfidence ?? null,
        callId: input.callId ?? null,
        supersedesInteractionId: input.supersedesInteractionId ?? null,
      },
      select: { id: true },
    });
    // The call happened → any earlier open callback task for this lead is done.
    // Runs BEFORE the create below, inside the same transaction, so a lead can
    // never end up with two open callback tasks.
    // Nobody was reached and nothing replaces the call: the booked one still stands.
    if (asks) await proposeLost({ tenantId: ctx.tenantId, leadId, reason: asks, by: ctx.actorAgentId ?? "app", signalId: `call~${interaction.id}`, note: asksNote }, tx);
    // They were reached and it was not a no, whoever logged it: a question from before the call is answered by it.
    else if (input.outcome !== "no_answer" && input.outcome !== "wrong_number") await withdrawProposals(tx, ctx.tenantId, leadId, { createdAt: { lt: input.occurredAt ?? now } });
    if (transitionPlan || !leavesCallOpen(input.outcome)) {
      // The callback a wrong result made was written right after it, so it is closed with it.
      const since = corrected?.createdAt ?? (budapestDay(calledAt) < budapestDay(now) ? calledAt : null);
      const replaced = transitionPlan?.data.outcome === "lost" || input.outcome === "callback_requested";
      await completeOpenLeadCallTasks(tx, leadId, ctx.tenantId, now, {
        keepIds: ahead.map((t) => t.id), ...(since && !replaced ? { keepAgreedSince: new Date(since.getTime() + 10_000) } : {}),
      });
    }
    const task = plan.callbackAt
      ? await tx.task.create({
          data: {
            tenantId: ctx.tenantId, leadId, companyId: lead.companyId, personId,
            assignedToId: input.assignedToId ?? ctx.userId,
            title: `Visszahívás: ${who}`, type: "call", category: "revenue_generating",
            status: "created", dueDate: plan.callbackAt,
          },
          select: { id: true },
        })
      : null;
    const bookingTask = plan.bookingAt
      ? await tx.task.create({
          data: {
            tenantId: ctx.tenantId, leadId, companyId: lead.companyId, personId,
            assignedToId: bookingHostId,
            title: `Demó: ${who}`, type: "meeting", category: "revenue_generating",
            status: "created", startsAt: plan.bookingAt, dueDate: plan.bookingAt,
            bookingKind: plan.bookingKind, estimatedMinutes: DEFAULT_BOOKING_MINUTES,
          },
          select: { id: true },
        })
      : null;
    if (newOwner != null) {
      // Only while it is still empty: someone may have taken the lead since it was read.
      const { count } = await tx.lead.updateMany({ where: { id: leadId, tenantId: ctx.tenantId, assignedToId: null }, data: { assignedToId: newOwner } });
      if (count === 0 && transitionPlan) {
        transitionPlan.data.assignedToId = (await tx.lead.findFirst({ where: { id: leadId, tenantId: ctx.tenantId }, select: { assignedToId: true } }))?.assignedToId ?? newOwner;
      }
    }
    if (callPlan.transition && transitionPlan) {
      await writeLeadTransition(tx, {
        leadId, tenantId: ctx.tenantId, fromStatus: lead.status, transition: callPlan.transition, plan: transitionPlan,
        companyId: lead.companyId, personId, who, actorUserId: ctx.userId, actorAgentId: ctx.actorAgentId,
        escalationUserId, now, acceptQuoteId: input.acceptQuoteId,
      });
    } else if (plan.callbackAt) {
      await setNextCall(tx, ctx.tenantId, leadId, "Visszahívás", plan.callbackAt);
    }
    if (input.outcome === "no_answer" && !transitionPlan && !logOnly && !givenUp) await retryUnanswered(tx, ctx.tenantId, leadId, calledAt);
    if (lead.companyId) {
      await tx.company.updateMany({ where: { id: lead.companyId, tenantId: ctx.tenantId }, data: { lastInteractionDate: input.occurredAt ?? now } });
    }
    if (input.outcome === "wants_offer" && !transitionPlan && !logOnly && OFFER_STAGES.includes(lead.status ?? "")) {
      await oweOffer(tx, ctx.tenantId, leadId, lead, who, lead.assignedToId ?? newOwner ?? ctx.userId, now, input);
    }
    return { interaction, task, bookingTask };
  }); } catch (e) {
    if (isLeadChanged(e)) return { error: LEAD_CHANGED_MSG, issues: {} };
    if (e instanceof Refused) return { error: e.message, issues: {} };
    throw e;
  }
  const { interaction, task, bookingTask } = txResult;
  if (!logOnly) await keepLeadDated(leadId, ctx.tenantId, now);
  const warning = plan.status ? await settleOrder(leadId, plan.status, ctx) : null;
  await recomputeCloseness({ tenantId: ctx.tenantId, companyId: lead.companyId, personId });

  // Conflict check on the WRITE (finding 5): a hand-typed date is the case that
  // actually happens. After the commit, flag-only — never blocks, never cancels.
  let bookingConflicts: BookingConflictInfo[] = [];
  if (bookingTask && plan.bookingAt && bookingHostId != null) try {
    const day = 86_400_000;
    const others = await loadBookings(ctx.tenantId, bookingHostId,
      new Date(plan.bookingAt.getTime() - day), new Date(plan.bookingAt.getTime() + day), bookingTask.id);
    const candidate = {
      id: bookingTask.id, startsAt: plan.bookingAt, minutes: DEFAULT_BOOKING_MINUTES, assignedToId: bookingHostId,
      kind: plan.bookingKind, dealValue: null,
      estimatedValue: lead.estimatedValue != null ? Number(lead.estimatedValue) : null,
    };
    const titles = new Map(others.map((o) => [o.id, o.title]));
    bookingConflicts = conflictsFor(candidate, others).map((c) => {
      const other = c.keep.id === candidate.id ? c.bump : c.keep;
      return {
        taskId: other.id,
        title: titles.get(other.id) ?? `Foglalás #${other.id}`,
        startsAt: other.startsAt.toISOString(),
        overlapMinutes: c.overlapMinutes,
        movable: c.bump.id === candidate.id ? "new" : "existing",
      };
    });
  } catch (err) {
    // The call and the booking are committed — a failed flag must not turn
    // into a 500 that makes the setter retry and log the call twice.
    reportError("leads.bookingConflicts", err, { leadId, bookingTaskId: bookingTask.id });
  }

  audit("interaction", interaction.id, "create", null,
    { type: "call", outcome: input.outcome, leadId, companyId: lead.companyId, personId }, auditOpts(ctx));
  if (task) {
    audit("task", task.id, "create", null, { title: `Visszahívás: ${who}`, dueDate: plan.callbackAt?.toISOString() ?? null, leadId }, auditOpts(ctx));
  }
  if (bookingTask) {
    audit("task", bookingTask.id, "create", null, { title: `Demó: ${who}`, startsAt: plan.bookingAt?.toISOString() ?? null, bookingKind: plan.bookingKind, leadId }, auditOpts(ctx));
  }
  if (plan.status || plan.lost) {
    audit("lead", leadId, "update",
      { status: lead.status, outcome: lead.outcome },
      { status: plan.status ?? lead.status, outcome: plan.lost ? "lost" : lead.outcome, lostReason: plan.lost?.lostReason ?? lead.lostReason },
      auditOpts(ctx));
  }

  if (plan.status) {
    await runAutomations({
      type: "lead_status_changed",
      tenantId: ctx.tenantId, leadId,
      companyId: lead.companyId, personId, companyName: lead.company?.name ?? null,
      toStatus: plan.status,
      fields: eventFields(lead, { status: plan.status, callOutcome: input.outcome }),
    });
  }

  // The company's campaign members waiting for a call move too, so the campaign does not call
  // again (C1). A correction does not: the call it corrects already moved them.
  if (lead.companyId != null && input.supersedesInteractionId == null) {
    try {
      // Dynamic: campaigns/service imports this module.
      const { advanceMembersForCall } = await import("@/lib/campaigns/service");
      await advanceMembersForCall({ tenantId: ctx.tenantId, userId: ctx.userId, appSlug: ctx.actorAgentId ?? undefined },
        lead.companyId, LEAD_CALL_TO_CAMPAIGN_OUTCOME[input.outcome], now);
    } catch (err) {
      reportError("leads.logLeadCallOutcome.campaignMembers", err, { leadId });
    }
  }

  // Last, because Google can be slow: the calls closed or moved above. Never throws.
  await syncLeadCallbackEvents(ctx.tenantId, leadId);
  return {
    success: true,
    interactionId: interaction.id,
    status: plan.status ?? lead.status,
    outcome: plan.lost || logOnly ? "lost" : "open",
    taskId: task?.id ?? null,
    bookingTaskId: bookingTask?.id ?? null,
    bookingConflicts,
    ...(asks ? { proposed: "lost" as const } : {}),
    ...(warning ? { warning } : {}),
  };
}
