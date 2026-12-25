import type { BookingKind } from "@/lib/booking/priority";
import type { CallOutcomeInput } from "./outcomes-schema";
import { CALL_OUTCOMES as COMPANY_CALL_OUTCOMES } from "@/lib/outreach/queue";
import {
  CALL_OUTCOME_EVENT, CALL_OUTCOME_LOST_REASON, MAX_ATTEMPTS, addWorkdays, cadenceTask, findTransition,
  type LeadTransition, type LifecycleLead, type TransitionInput,
} from "./lifecycle";
import { en } from "@/lib/en";
import { endsJob } from "./next-move";

// Lead call-outcome logging — PURE module (no DB), shared by the UI modal, the
// server action and the public API. The note-required / callback rules live in
// the Zod schema in ./outcomes-schema; the stage/outcome transition lives in planCallOutcome.
// Client screens import this file, so it must not import zod (277 KB in the browser), directly or through another module.
// The DB side (one shared server function) is lib/leads/service.ts.

export const LEAD_OUTCOMES = ["open", "won", "lost"] as const;
export type LeadOutcome = (typeof LEAD_OUTCOMES)[number];
export const LEAD_OUTCOME_LABEL: Record<LeadOutcome, string> = {
open: "Open",
  won: "Won",
  lost: "Lost",
};

export const CALL_OUTCOMES = [
  { key: "no_answer",          label: "Nem vette fel" },
  { key: "wrong_number",       label: "Rossz szám" },
  { key: "not_interested",     label: "Nem érdekli" },
  { key: "disqualified",       label: "Diszkvalifikált" },
  { key: "callback_requested", label: "Visszahívást kért" },
  { key: "meeting_booked",     label: "Időpontot foglaltunk" },
  { key: "wants_offer",        label: "Ajánlatot kér" },
  { key: "offer_accepted",     label: "Elfogadta az ajánlatot" },
] as const;
export type CallOutcomeKey = (typeof CALL_OUTCOMES)[number]["key"];

/** Stages where the customer has an offer in hand to say yes to. */
export const offerIsOut = (stage: string | null) => stage === "offer_sent" || stage === "demo_done";

/** A lost lead only logs the call: what needs a working lead waits until it is reopened. */
const NEEDS_OPEN: readonly CallOutcomeKey[] = ["wants_offer", "callback_requested", "meeting_booked"];

/** The full list for the board and the drive screen; "accepted" only where an offer is out (null = stage not known).
 *  Labels for the screen; CALL_OUTCOMES itself stays Hungarian (weekly mail, task text). */
export const outcomesFor = (stage: string | null) =>
CALL_OUTCOMES.filter((o) => (o.key !== "offer_accepted" || offerIsOut(stage)) && !(stage === "lost" && NEEDS_OPEN.includes(o.key)))
    .map((o) => ({ key: o.key, label: en(o.label) }));

/**
 * The results the lead page offers after a call, by stage: only the ones that can be true there. `disqualified` is a
 * reason of "Not wanted", so it has no button.
 */
export interface CallResult { key: CallOutcomeKey; label: string }
export function callResultsFor(stage: string): CallResult[] {
  const offerOut = offerIsOut(stage);
  const done = stage === "ordered";
  const all: CallResult[] = [
    { key: "no_answer", label: "Nem vette fel" },
    ...(offerOut ? [{ key: "offer_accepted", label: "Elfogadta" } as const] : []),
    ...(!done ? [{ key: "wants_offer", label: offerOut ? "Új ajánlatot kér" : "Ajánlatot kér" } as const] : []),
    { key: "callback_requested", label: "Később hívjam" },
    { key: "meeting_booked", label: "Időpontot kér" },
    { key: "not_interested", label: "Nem kéri" },
    { key: "wrong_number", label: "Rossz szám" },
  ];
  return stage === "lost" ? all.filter((r) => !NEEDS_OPEN.includes(r.key)) : all;
}

/**
 * Call LABELS (raw60 D20, Péter): what kind of call it was, deliberately NOT a
 * numbered sequence. Counts per lead are a signal.
 */
export const CALL_TYPES = [
  { key: "qualification",  label: "Qualification call" },
  { key: "support",        label: "Question, price objection or clarification" },
  { key: "booking",        label: "Arranging a time (after acceptance)" },
  { key: "offer_followup", label: "Machine offer follow-up" },
] as const;
export type CallTypeKey = (typeof CALL_TYPES)[number]["key"];
export const CALL_TYPE_KEYS = CALL_TYPES.map((t) => t.key) as [CallTypeKey, ...CallTypeKey[]];
export function callTypeLabel(key: string | null): string {
  return CALL_TYPES.find((t) => t.key === key)?.label ?? key ?? "-";
}
/**
 * The call outcomes that CLOSE the lead as lost. Péter's rule (BRIEFING addendum
 * 2026-09-07): "mandatory note on every outcome, INCLUDING a reason for
 * lost/disqualified" — the outcome key on its own is not a reason, so these two
 * additionally require a short free-text `lostReason`.
 */
/** Every call result that closes the lead: the server closes on it, and each screen asks first when that ends an order. */
export const closesLead = (key: string) => Object.hasOwn(CALL_OUTCOME_LOST_REASON, key);
export const callEndsJob = (stage: string | null, key: string) => closesLead(key) && endsJob(stage, "lost");

/** The ones that need a typed reason ("Rossz szám" says it all). */
export const LOST_CALL_OUTCOMES: readonly CallOutcomeKey[] = ["not_interested", "disqualified"];
export function isLostCallOutcome(key: string): boolean {
  return (LOST_CALL_OUTCOMES as readonly string[]).includes(key);
}
/**
 * Outcomes whose `.superRefine` rule (./outcomes-schema) requires an extra field beyond the
 * note (callbackAt / demoWith / lostReason) — the client uses this only to
 * decide which field to reveal; the schema is what actually enforces it.
 */
export const CALL_OUTCOMES_NEEDING_DETAIL: readonly CallOutcomeKey[] = [
  "callback_requested",
  "meeting_booked",
  "not_interested",
  "disqualified",
];
/** Shortest reason we accept anywhere. "x" is not a reason. */
export const LOST_REASON_MIN = 3;
export const LOST_REASON_MAX = 500;
export const TECHNOLOGY_WORD_MAX = 120;
export const CALL_OUTCOME_KEYS = CALL_OUTCOMES.map((o) => o.key) as [CallOutcomeKey, ...CallOutcomeKey[]];

export function callOutcomeLabel(key: string | null): string {
  // A call logged from /calls or Régi ügyfelek carries that list's own keys ("wants", "note").
  if (key === "reached") return "Elértem"; // PROPOSAL copy
  return CALL_OUTCOMES.find((o) => o.key === key)?.label
    ?? COMPANY_CALL_OUTCOMES.find((o) => o.interactionOutcome === key)?.label ?? key ?? "-";
}

/** Stage a lead lands in when it asks for a callback. */
export const RECALL_STATUS = "recall";

/**
 * The actor-dependent booking rules (Kai ruling 2026-09-17, PR #97 finding 1).
 *
 * - UI users (modal, /drive) MUST give a date + rung for `meeting_booked`.
 * - API/agent callers keep the pre-booking contract: the fields are optional,
 *   and without them no booking task is created. Making them mandatory would
 *   turn every existing caller's working payload into a 400.
 * - Whoever sends a date: it cannot be in the past.
 *
 * Returns the first problem as a Zod-style issue, or null.
 */
export function bookingIssue(
  input: Pick<CallOutcomeInput, "outcome" | "bookingAt"> & { existingBookingTaskId?: number },
  actor: "user" | "agent",
  now: Date,
): { path: "bookingAt"; message: string } | null {
  if (input.outcome !== "meeting_booked") return null;
  if (!input.bookingAt) {
    // Booked in the drawer already: the time lives on that task.
    if (input.existingBookingTaskId) return null;
    return actor === "user" ? { path: "bookingAt", message: "Foglaláshoz dátum és óra kötelező" } : null;
  }
  if (input.bookingAt.getTime() < now.getTime()) {
    return { path: "bookingAt", message: "A foglalás időpontja nem lehet a múltban" };
  }
  return null;
}

export interface CallOutcomePlan {
  /** The lead_status_transitions row this call applies; null = no stage change (log only). */
  transition: LeadTransition | null;
  /** What the move carries (attempts, cadence tasks, recall, lost code, next action). */
  input: TransitionInput;
  /** A plain callback task, only when callback_requested has no transition from this stage. */
  callbackAt: Date | null;
  /** A booking task to create (meeting_booked only). */
  bookingAt: Date | null;
  bookingKind: BookingKind | null;
}

/**
 * What a call outcome does to the lead, pure. The move comes from the tenant's
 * transition table (W2 spec section 4), never a hard-coded chain: an outcome
 * with no row from the current stage only logs the call. `ahead` is the next call that still stands after an unanswered one:
 * the try counts, but no other call is planned before or instead of it.
 */
export function planCallOutcome(
  input: CallOutcomeInput,
  /** recallMissed: parked, and the call it waited for is the one nobody answered. */
  lead: LifecycleLead & { recallMissed?: boolean },
  table: readonly LeadTransition[],
  now: Date = new Date(),
  ahead: { title: string; dueDate: Date } | null = null,
): CallOutcomePlan {
  const from = lead.status ?? "new";
  let event = CALL_OUTCOME_EVENT[input.outcome];
  const ti: TransitionInput = {};
  const plan: CallOutcomePlan = { transition: null, input: ti, callbackAt: null, bookingAt: null, bookingKind: null };

  switch (input.outcome) {
    case "no_answer": {
      // Calls logged on the company count too, but giving up is a step out of "contacting": the first call from here never is,
      // and what follows it is one more call (attempt 7), not the closing mail.
      // A parked lead whose date came starts a new round: the tries before it was parked are not this round's.
      const tries = lead.recallMissed ? 1 : from === "contacting" ? lead.attempts + 1 : Math.min(lead.attempts + 1, MAX_ATTEMPTS - 2);
      const waitsFor = ahead != null && lead.nextDue?.getTime() === ahead.dueDate.getTime();
      const n = waitsFor ? Math.min(tries, MAX_ATTEMPTS - 1) : tries; // no giving up before a call that is agreed
      if (n >= MAX_ATTEMPTS) {
        event = "attempts_exhausted";
        ti.attempts = MAX_ATTEMPTS;
        break;
      }
      ti.attempts = n;
      const day0 = from === "contacting" && lead.statusEnteredAt ? lead.statusEnteredAt : now;
      const planned = cadenceTask(n + 1, day0, now);
      const stands = ahead && (waitsFor || (planned && ahead.dueDate <= planned.dueDate)) ? ahead : null;
      const next = stands ? null : planned;
      ti.tasks = [];
      // Spec 5: email right after the first missed call. A TASK, nothing is sent.
      if (n === 1) ti.tasks.push({ title: "Email a nem fogadott hívás után", type: "email", dueDate: now });
      if (stands) {
        ti.nextAction = stands.title;
        ti.nextDue = stands.dueDate;
      }
      if (next) {
        ti.tasks.push(next);
        ti.nextAction = next.title;
        ti.nextDue = next.dueDate;
      }
      break;
    }
    case "callback_requested":
      ti.recallReason = "timing";
      ti.recallDate = input.callbackAt ?? null;
      if (input.assignedToId != null) ti.ownerId = input.assignedToId;
      break;
    case "meeting_booked":
      plan.bookingAt = input.bookingAt ?? null;
      plan.bookingKind = input.bookingKind ?? null;
      ti.nextAction = input.bookingAt ? (from === "offer_sent" ? "Demó" : "Egyeztetés") : "Időpont egyeztetése";
      ti.nextDue = input.bookingAt ?? addWorkdays(now, 3);
      break;
  }
  if (closesLead(input.outcome)) {
    ti.lostReason = input.lostCode ?? CALL_OUTCOME_LOST_REASON[input.outcome];
    ti.lostNote = input.lostReason ?? null;
  }
  // The same answer has another event name in these stages; a parked lead has no row of its own to come back on a call.
  if (input.outcome === "wants_offer" && from === "discovery_booked") event = "meeting_done_fit";
  if (input.outcome === "offer_accepted" && from === "demo_done") event = "order_placed";
  plan.transition = event ? findTransition(table, from, event) : null;
  if (lead.recallMissed) plan.transition = { from, event: "call_no_answer", to: "contacting", action: null };
  if (input.outcome === "wants_offer" && from === "recall") plan.transition = { from, event, to: "qualified", action: null };
  // A lost outcome past the call stages (qualified, offer_sent, demo_*, recall)
  // still closes the lead: the manual-close row exists from every open stage.
  if (!plan.transition && ti.lostReason) plan.transition = findTransition(table, from, "lead_lost");
  if (input.outcome === "callback_requested" && !plan.transition) plan.callbackAt = input.callbackAt ?? null;
  return plan;
}

/** Callback-due badge tone for a due date: overdue → red, due within 24h → soft, else null. */
export function callbackTone(due: Date | string | null | undefined, now: Date = new Date()): "overdue" | "soon" | null {
  if (!due) return null;
  const ms = new Date(due).getTime() - now.getTime();
  if (ms < 0) return "overdue";
  if (ms <= 24 * 3_600_000) return "soon";
  return null;
}

/** Whole days since a date ("soha" when never). */
export function daysSince(date: Date | string | null | undefined, now: Date = new Date()): number | null {
  if (!date) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(date).getTime()) / 86_400_000));
}
