// W2 lead lifecycle (docs: workspace docs/birdsview/gtm-system-2026-11-08/W2-lifecycle-spec.md).
// PURE module, no DB: stage keys, the allowed-transition table (the default seed;
// a tenant's live table is lead_status_transitions), cadence, SLA, recall
// defaults, stage-entry tasks, max-age and the daily digest. The DB side is
// lib/leads/service.ts (changeLeadStatus) and lib/leads/lifecycle-sweep.ts.
//
// Automations here PLAN TASKS ONLY. Nothing in this file or its callers sends an
// email, SMS or message to a lead: "email"/"sms" below are task types a human
// (or a later lane) acts on.

import { DEFAULT_RULES, type SalesRules } from "@/lib/sales-rules";
import { isWake } from "./kinds";

export const MAIN_STAGES = [
  "new", "contacting", "discovery_booked", "qualified", "offer_sent",
  "demo_booked", "demo_done", "won",
] as const;
export const SIDE_STAGES = ["recall", "lost"] as const;
export type LeadStage = (typeof MAIN_STAGES)[number] | (typeof SIDE_STAGES)[number];
export const ALL_STAGES: readonly string[] = [...MAIN_STAGES, ...SIDE_STAGES];
/** Closed stages: no owner / next action needed, never swept. */
export const CLOSED_STAGES: readonly string[] = ["won", "lost"];
export const isOpenStage = (s: string | null) => s != null && !CLOSED_STAGES.includes(s);

export const MAX_ATTEMPTS = 8;

// Péter's words first (Áron, 2026-11-09), then the older W2 codes. Keys stay
// English slugs (stored in leads.lost_reason). The Hungarian labels are what a typed or stored reason is matched against.
export const LOST_REASONS = [
  "unqualified", "not_our_service", "offer_declined", "unreachable", "price", "chose_competitor",
  "project_cancelled", "other",
  "no_need", "invalid_contact", "did_in_house", "bought_machine_elsewhere",
] as const;
export type LostReason = (typeof LOST_REASONS)[number];
export const isLostReason = (s: unknown): s is LostReason => (LOST_REASONS as readonly unknown[]).includes(s);
export const LOST_REASON_LABEL_HU: Record<LostReason, string> = {
  unqualified: "Minősíthetetlen (nem releváns megkeresés)",
  not_our_service: "Nem ez kell neki",
  offer_declined: "Nem fogadta el az ajánlatot",
  unreachable: "Nem elérhető",
  price: "Árban nem egyeztünk",
  chose_competitor: "Mást választott",
  project_cancelled: "Projekt elmaradt",
  other: "Egyéb (megjegyzés kötelező)",

  no_need: "Nincs rá szüksége",
  invalid_contact: "Hibás elérhetőség / spam",
  did_in_house: "Saját maga megoldotta",
  bought_machine_elsewhere: "Máshol vett gépet",
};
/** On screen. */
export const LOST_REASON_LABEL: Record<LostReason, string> = {
  unqualified: "Unqualified (not a relevant enquiry)",
  not_our_service: "Not what they need",
  offer_declined: "Turned down the offer",
  unreachable: "Unreachable",
  price: "Could not agree on price",
  chose_competitor: "Chose someone else",
  project_cancelled: "Project cancelled",
  other: "Other (note required)",
  no_need: "No need for it",
  invalid_contact: "Wrong contact details or spam",
  did_in_house: "Did it themselves",
  bought_machine_elsewhere: "Bought the machine elsewhere",
};
export const lostReasonLabel = (key: string | null | undefined): string =>
  key ? (isLostReason(key) ? LOST_REASON_LABEL[key] : key) : "-";
/** A typed reason: the key, or one of the labels (any case, with or without the parenthesis), else null. */
export function matchLostReason(text: string | null | undefined): LostReason | null {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return null;
  if (isLostReason(t)) return t;
  for (const k of LOST_REASONS) {
    for (const label of [LOST_REASON_LABEL_HU[k].toLowerCase(), LOST_REASON_LABEL[k].toLowerCase()]) {
      if (t === label || t === label.replace(/\s*\(.*\)\s*$/, "")) return k;
    }
  }
  return null;
}
/** Only "Egyéb" needs a note (Péter's list). */
export const LOST_REASONS_NEEDING_NOTE: readonly LostReason[] = ["other"];

/** lead_status_history event: a reply that waited for a check is a lead (a person said so, or a good campaign reply did). */
export const REPLY_CONFIRMED_EVENT = "reply_confirmed";
/** "Nem lead" on a waiting reply: written right before its lost close, so that close can be told from every other one. */
export const REPLY_DISMISSED_EVENT = "reply_dismissed";

export const RECALL_REASONS = ["timing", "budget_cycle", "no_decision", "unreachable", "no_show"] as const;
export type RecallReason = (typeof RECALL_REASONS)[number];
export const RECALL_REASON_LABEL: Record<RecallReason, string> = {
  timing: "Not now (their own date)",
  budget_cycle: "Budget: next year",
  no_decision: "No decision",
  unreachable: "Unreachable",
  no_show: "Did not show up",
};

export const BUYER_TYPES = ["company", "private"] as const;
export const INTENTS = ["service_concrete", "service_vague", "rental", "purchase", "unknown"] as const;
/**
 * The W2 lead columns from the form answers (W7 landing, 2026-11-09). Landing
 * slugs map onto the CHECK-constrained values; anything unknown stays unset
 * rather than guessed. `device` (rent or buy, undecided) and `info` are
 * `unknown` until the first call. buyer_type falls back to the older
 * `situation` answer (company / private).
 */
// Keep in step with the CASE in migration 20261109200000_backfill_lead_intent_buyer_type.
const INTENT_FROM_FORM: Record<string, (typeof INTENTS)[number]> = {
  service_concrete: "service_concrete", service_vague: "service_vague", service: "service_vague",
  rental: "rental", purchase: "purchase", device: "unknown", info: "unknown", unknown: "unknown",
};
export function w2FieldsFromAnswers(answers: Record<string, string>): { intent?: (typeof INTENTS)[number]; buyerType?: (typeof BUYER_TYPES)[number] } {
  const out: { intent?: (typeof INTENTS)[number]; buyerType?: (typeof BUYER_TYPES)[number] } = {};
  const intent = INTENT_FROM_FORM[(answers.intent ?? "").trim().toLowerCase()];
  if (intent) out.intent = intent;
  const bt = (answers.buyer_type ?? answers.situation ?? "").trim().toLowerCase();
  if (bt === "company" || bt === "private") out.buyerType = bt;
  return out;
}

export const OFFER_TYPES = ["service", "rental", "purchase"] as const;
export const OFFER_TYPE_LABEL: Record<(typeof OFFER_TYPES)[number], string> = {
  service: "Service (survey)", rental: "Equipment rental", purchase: "Equipment purchase",
};
export type OfferType = (typeof OFFER_TYPES)[number];
/** What the lead buys: what was set, else what they said they want, else a survey (what nearly every lead asks for). */
export function offerTypeOf(lead: { offerType?: string | null; intent?: string | null }): OfferType {
  if ((OFFER_TYPES as readonly unknown[]).includes(lead.offerType)) return lead.offerType as OfferType;
  return lead.intent === "rental" || lead.intent === "purchase" ? lead.intent : "service";
}

/**
 * Demo credit (Áron 2026-11-09, replaces the W2 spec's 30 days): the demo fee is
 * credited when, within 14 days of demo_done, the lead orders at least 100 m2 of
 * service, any rental or any purchase. Same rule as the offer PDF text.
 */
export const DEMO_CREDIT_DAYS = 14;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ── Transition table (spec section 4) ───────────────────────────────

export interface LeadTransition {
  from: string;
  event: string;
  to: string;
  /** What the move creates, human-readable (the spec's "Action created" column). */
  action: string | null;
}

const OPEN_STAGES_FOR_CLOSE = ["new", "contacting", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done", "recall"];
const OPEN_FOR_INBOUND = ["new", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done", "recall"];
// The first call from `new` has the same outcomes as a call while contacting.
const CALL_ROWS = (from: string): LeadTransition[] => [
  { from, event: "call_no_answer", to: "contacting", action: "next call per cadence" },
  { from, event: "call_meeting_booked", to: "discovery_booked", action: "calendar event + recap" },
  { from, event: "call_qualified", to: "qualified", action: "set offer_type" },
  { from, event: "call_not_now", to: "recall", action: "recall_date = their date" },
  { from, event: "call_no_fit", to: "lost", action: "lost_reason" },
  { from, event: "call_wrong_number", to: "lost", action: "lost_reason invalid_contact" },
];

/** The default seed. The SQL seed for tenant 1 is generated from this list. */
export const DEFAULT_TRANSITIONS: LeadTransition[] = [
  ...CALL_ROWS("new"),
  { from: "new", event: "sla_missed", to: "new", action: "escalation task to Áron" },
  ...CALL_ROWS("contacting"),
  // Reached, a second call agreed (Kai, 2026-11-09): stays in contacting, attempts + 1.
  { from: "new", event: "call_logged", to: "contacting", action: "second call task" },
  { from: "contacting", event: "call_logged", to: "contacting", action: "second call task" },
  { from: "contacting", event: "attempts_exhausted", to: "recall", action: "closing email task, recall unreachable 60 d" },
  { from: "discovery_booked", event: "meeting_no_show", to: "discovery_booked", action: "call + email, rebook (max 2)" },
  { from: "discovery_booked", event: "meeting_no_show_twice", to: "recall", action: "closing email task, recall no_show" },
  { from: "discovery_booked", event: "meeting_done_fit", to: "qualified", action: "set offer_type, notes" },
  { from: "discovery_booked", event: "meeting_done_no_fit", to: "lost", action: "lost_reason" },
  { from: "qualified", event: "offer_sent", to: "offer_sent", action: "follow-up call tasks day 2, 5, 10" },
  { from: "offer_sent", event: "demo_booked", to: "demo_booked", action: "calendar event, payment terms" },
  { from: "offer_sent", event: "call_meeting_booked", to: "demo_booked", action: "calendar event, payment terms" },
  { from: "offer_sent", event: "offer_silent", to: "offer_sent", action: "follow-up call" },
  { from: "offer_sent", event: "offer_expired", to: "recall", action: "closing email task, recall no_decision" },
  { from: "offer_sent", event: "offer_declined", to: "lost", action: "lost_reason" },
  { from: "demo_booked", event: "demo_delivered", to: "demo_done", action: "report + decision call task, demo credit clock" },
  { from: "demo_booked", event: "demo_cancelled", to: "recall", action: "ask reason" },
  { from: "demo_booked", event: "demo_declined", to: "lost", action: "lost_reason" },
  { from: "demo_done", event: "demo_followed_up", to: "demo_done", action: "follow-up day 3, 7, 14" },
  { from: "demo_done", event: "demo_expired", to: "recall", action: "closing email task, recall no_decision" },
  { from: "recall", event: "recall_date_reached", to: "contacting", action: "review note, one personal touch" },
  { from: "recall", event: "recall_unreachable_twice", to: "lost", action: "none" },
  ...OPEN_FOR_INBOUND.map((from) => ({ from, event: "inbound_received", to: "contacting", action: "call task, nurture paused" })),
  { from: "contacting", event: "inbound_received", to: "contacting", action: "call task, nurture paused" },
  { from: "lost", event: "inbound_received", to: "new", action: "history shown" },
  // The pre-W2 outcome control (Nyitott / Vesztett) stays: it closes or reopens
  // through the table, so every close is still a logged, reasoned move.
  ...OPEN_STAGES_FOR_CLOSE.map((from) => ({ from, event: "lead_lost", to: "lost", action: "lost_reason (manual close)" })),
  { from: "lost", event: "lead_reopened", to: "new", action: "call task" },
];

/**
 * The yes. It is in no table, so nobody drags or sets a sale to "Accepted": lib/work/accept.ts makes the job and this move
 * together. A demo they accept leaves the sale open: it waits for the demo.
 */
export const ACCEPTED_EVENT = "accepted";
export const DEMO_ACCEPTED_EVENT = "demo_accepted";
export const acceptMove = (from: string, demo: boolean): LeadTransition =>
  demo ? { from, event: DEMO_ACCEPTED_EVENT, to: "demo_booked", action: null } : { from, event: ACCEPTED_EVENT, to: "won", action: null };
/** Rows a tenant's table still has from before jobs had their own record. */
export const isRetired = (t: Pick<LeadTransition, "from" | "to">) => t.from === "ordered" || t.to === "ordered" || t.to === "won";

export function findTransition(table: readonly LeadTransition[], from: string, event: string): LeadTransition | null {
  return table.find((t) => t.from === from && t.event === event) ?? null;
}

/** Every event that moves `from` to `to` (a board drag picks the first). */
export function transitionsBetween(table: readonly LeadTransition[], from: string, to: string): LeadTransition[] {
  return table.filter((t) => t.from === from && t.to === to);
}

// ── Budapest wall clock ─────────────────────────────────────────────

const TZ = "Europe/Budapest";

export function budapestParts(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TZ, year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23",
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day),
    h: Number(p.hour), min: Number(p.minute),
    dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** The UTC instant of a Budapest wall-clock time (DST-correct via the offset at that day). */
export function atBudapest(y: number, m: number, d: number, h: number, min = 0): Date {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const p = budapestParts(new Date(guess));
  const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - guess;
  return new Date(guess - offset);
}

/** Midnight at the end of that day in Budapest. The morning round runs at 8 or 9 there, by the season. */
export function budapestDayEnd(now: Date): Date {
  const p = budapestParts(now);
  return atBudapest(p.y, p.m, p.d + 1, 0);
}

const isWorkday = (dow: number) => dow >= 1 && dow <= 5;

/** Next working day (Mon-Fri) at h:min Budapest, strictly after `from`'s calendar day. */
function nextWorkdayAt(from: Date, h: number, min: number): Date {
  // shortcut: Hungarian public holidays are ignored; add a holiday list when the first one bites.
  let t = new Date(from.getTime());
  for (let i = 0; i < 8; i++) {
    t = new Date(t.getTime() + DAY);
    const p = budapestParts(t);
    if (isWorkday(p.dow)) return atBudapest(p.y, p.m, p.d, h, min);
  }
  return t;
}

/**
 * First-call SLA (spec 4, row 1): 1 working hour (or what the business set) inside Mon-Fri 8-17 Budapest;
 * outside hours (or too late to fit the hour) the next working morning 9:30.
 */
export function slaDeadline(createdAt: Date, { firstCallHours }: Pick<SalesRules, "firstCallHours"> = DEFAULT_RULES): Date {
  const p = budapestParts(createdAt);
  if (isWorkday(p.dow) && p.h >= 8 && p.h < 17 - firstCallHours) return new Date(createdAt.getTime() + firstCallHours * HOUR);
  if (isWorkday(p.dow) && p.h < 8) return atBudapest(p.y, p.m, p.d, 9, 30);
  return nextWorkdayAt(createdAt, 9, 30);
}

/** `n` working days after `from`, same clock time (used for "1 working day" SLAs). */
export function addWorkdays(from: Date, n: number): Date {
  let t = from;
  for (let i = 0; i < n; i++) {
    const p = budapestParts(t);
    const next = nextWorkdayAt(t, p.h, p.min);
    t = next;
  }
  return t;
}

// ── Attempt cadence (spec 5) ────────────────────────────────────────

export interface CadenceStep {
  attempt: number;
  /** Offset from day 0 = when the lead entered `contacting` (the first attempt). */
  offsetMs: number;
  type: "call" | "email";
  /** PROPOSAL copy (Hungarian, pending Áron). */
  title: string;
}

export const CADENCE: CadenceStep[] = [
  { attempt: 1, offsetMs: 0, type: "call", title: "1. hívás" },
  { attempt: 2, offsetMs: 3.5 * HOUR, type: "call", title: "2. hívás" },
  { attempt: 3, offsetMs: 2 * DAY, type: "call", title: "3. hívás" },
  { attempt: 4, offsetMs: 4 * DAY, type: "call", title: "4. hívás + rövid email példa szkennel" },
  { attempt: 5, offsetMs: 7 * DAY, type: "call", title: "5. hívás" },
  { attempt: 6, offsetMs: 9 * DAY, type: "call", title: "6. hívás + SMS" },
  { attempt: 7, offsetMs: 12 * DAY, type: "call", title: "7. hívás, más napszakban" },
  { attempt: 8, offsetMs: 14 * DAY, type: "email", title: "Záró email: válaszoljon, ha újranyitná" },
];

/**
 * The cadence step for attempt `n` (1..8), due at day0 + offset. A call made later than planned pushes the next one back:
 * it keeps at least the gap between the two steps, counted from now, or it would be due again right after the call.
 */
export function cadenceTask(n: number, day0: Date, now: Date): { title: string; type: "call" | "email"; dueDate: Date } | null {
  const step = CADENCE.find((c) => c.attempt === n);
  if (!step) return null;
  const gapMs = step.offsetMs - (CADENCE.find((c) => c.attempt === n - 1)?.offsetMs ?? 0);
  const due = new Date(Math.max(day0.getTime() + step.offsetMs, now.getTime() + gapMs));
  return { title: step.title, type: step.type, dueDate: due };
}

// ── Recall defaults (spec 6) ────────────────────────────────────────

export function recallDefaultDate(reason: RecallReason, now: Date): Date {
  switch (reason) {
    case "timing": return new Date(now.getTime() + 90 * DAY);
    case "budget_cycle": {
      const p = budapestParts(now);
      return atBudapest(p.y + 1, 1, 6, 9, 0); // first working week of January
    }
    case "no_decision": return new Date(now.getTime() + 60 * DAY);
    case "unreachable": return new Date(now.getTime() + 60 * DAY);
    case "no_show": return new Date(now.getTime() + 30 * DAY);
  }
}

// Which recall reason a move into recall carries when the caller gives none.
export const RECALL_REASON_BY_EVENT: Record<string, RecallReason> = {
  attempts_exhausted: "unreachable",
  call_not_now: "timing",
  meeting_no_show_twice: "no_show",
  offer_expired: "no_decision",
  demo_expired: "no_decision",
  demo_cancelled: "timing",
};
// Which lost reason a move into lost carries when the caller gives none.
export const LOST_REASON_BY_EVENT: Record<string, LostReason> = {
  offer_declined: "offer_declined",
  demo_declined: "offer_declined",
  call_wrong_number: "invalid_contact",
  recall_unreachable_twice: "unreachable",
};

// ── Tasks a stage entry creates (spec 4 "Action created", tasks only) ──

export interface PlannedTask {
  title: string;
  type: "call" | "email" | "meeting" | "internal";
  dueDate: Date;
  /** Assign to the escalation user (Áron) instead of the owner. */
  escalate?: boolean;
}

/**
 * Tasks created when a lead ENTERS `to` via `event` (not on self-transitions,
 * those are planned by their own event). The first one becomes the lead's
 * next_action / next_due when the caller gave none.
 */
export function entryTasks(to: string, event: string, now: Date, ctx: { recallDate?: Date | null; rules?: SalesRules } = {}): PlannedTask[] {
  const rules = ctx.rules ?? DEFAULT_RULES;
  // Back from a pause, at whatever stage it stood: one call, not the tasks of a stage it entered long ago.
  if (isWake(event)) return [{ title: "Visszahívás esedékes: átnézés + egy személyes megkeresés", type: "call", dueDate: now }];
  switch (to) {
    case "contacting":
      if (event === "inbound_received") return [{ title: "Bejövő válasz: hívd vissza", type: "call", dueDate: new Date(now.getTime() + HOUR) }];
      return [];
    case "new":
      return event === "lead_reopened" || event === "inbound_received"
        ? [{ title: "Újranyitott lead: hívás", type: "call", dueDate: new Date(now.getTime() + HOUR) }]
        : [];
    case "qualified":
      return [{ title: "Ajánlat összeállítása és kiküldése", type: "internal", dueDate: addWorkdays(now, rules.offerDays) }];
    case "offer_sent":
      return rules.followUpDays.map((d) => ({ title: `Ajánlat utánkövetés (${d}. nap)`, type: "call" as const, dueDate: new Date(now.getTime() + d * DAY) }));
    case "demo_done":
      return [
        { title: "Demó riport kiküldése + döntési hívás", type: "call", dueDate: addWorkdays(now, 2) },
        { title: "Demó utánkövetés (3. nap)", type: "call", dueDate: new Date(now.getTime() + 3 * DAY) },
        { title: "Demó utánkövetés (7. nap): a jóváírás a 14. napig él (min. 100 m², bérlés vagy vásárlás)", type: "call", dueDate: new Date(now.getTime() + 7 * DAY) },
        { title: "Demó utánkövetés (14. nap)", type: "call", dueDate: new Date(now.getTime() + 14 * DAY) },
        { title: "Demó jóváírás ma lejár (14. nap): min. 100 m² szolgáltatás, bérlés vagy vásárlás esetén jár", type: "internal", dueDate: new Date(now.getTime() + DEMO_CREDIT_DAYS * DAY) },
      ];
    case "recall": {
      // Spec 4: these moves into recall come with a closing email ("reply to reopen"), as a task.
      const closing: PlannedTask[] = ["meeting_no_show_twice", "offer_expired", "demo_expired"].includes(event)
        ? [{ title: "Záró email: válaszoljon, ha újranyitná", type: "email", dueDate: now }]
        : [];
      return ctx.recallDate ? [...closing, { title: "Visszahívás", type: "call", dueDate: ctx.recallDate }] : closing;
    }
    default:
      // discovery_booked / demo_booked: the dated meeting IS the next action (caller supplies it).
      return [];
  }
}

// ── Max age per stage (spec 2) and the 08:00 digest ─────────────────

export interface DigestLead {
  id: number;
  name: string;
  status: string | null;
  ownerName: string | null;
  attempts: number;
  nextAction: string | null;
  nextDue: Date | null;
  statusEnteredAt: Date | null;
  recallDate: Date | null;
}

/** The moment a lead in its stage is past the spec's max age, or null (no limit / closed). */
export function maxAgeDeadline(lead: Pick<DigestLead, "status" | "statusEnteredAt" | "nextDue" | "recallDate">, rules: SalesRules = DEFAULT_RULES): Date | null {
  const t = lead.statusEnteredAt;
  switch (lead.status) {
    case "new": return t ? slaDeadline(t, rules) : null;
    case "contacting": return t ? new Date(t.getTime() + 14 * DAY) : null;
    case "discovery_booked": return lead.nextDue ? new Date(lead.nextDue.getTime() + DAY) : null;
    case "qualified": return t ? addWorkdays(t, rules.offerDays) : null;
    case "offer_sent": return t ? new Date(t.getTime() + Math.max(...rules.followUpDays) * DAY) : null;
    case "demo_booked": return lead.nextDue;
    case "demo_done": return t ? new Date(t.getTime() + 14 * DAY) : null;
    case "recall": return lead.recallDate;
    default: return null;
  }
}

export interface Digest {
  dueToday: DigestLead[];
  overdue: DigestLead[];
  pastMaxAge: DigestLead[];
  noNextAction: DigestLead[];
  text: string;
}

/** End of `now`'s Budapest calendar day. */
function endOfBudapestDay(now: Date): Date {
  const p = budapestParts(now);
  return new Date(atBudapest(p.y, p.m, p.d, 0, 0).getTime() + DAY);
}

export const NOTHING_DUE = "Nincs teendő.";
/** Pure: the 08:00 sweep content (spec 4, last line). Closed leads are ignored. */
export function buildDigest(leads: DigestLead[], now: Date, rules: SalesRules = DEFAULT_RULES): Digest {
  const open = leads.filter((l) => isOpenStage(l.status));
  const eod = endOfBudapestDay(now).getTime();
  const overdue = open.filter((l) => l.nextDue && l.nextDue.getTime() < now.getTime());
  const dueToday = open.filter((l) => l.nextDue && l.nextDue.getTime() >= now.getTime() && l.nextDue.getTime() < eod);
  const pastMaxAge = open.filter((l) => {
    const d = maxAgeDeadline(l, rules);
    return d != null && d.getTime() < now.getTime();
  });
  const noNextAction = open.filter((l) => !l.nextAction || !l.nextDue || !l.ownerName);
  const line = (l: DigestLead) =>
    `- #${l.id} ${l.name} [${l.status}${l.attempts ? `, ${l.attempts}. próbálkozás` : ""}]` +
    `${l.nextAction ? `: ${l.nextAction}` : ""}${l.ownerName ? ` (${l.ownerName})` : ""}`;
  const section = (title: string, xs: DigestLead[]) => (xs.length ? [`${title} (${xs.length})`, ...xs.map(line)] : []);
  const text = [
    ...section("Ma esedékes", dueToday),
    ...section("Lejárt", overdue),
    ...section("Túl régóta egy fázisban", pastMaxAge),
    ...section("Nincs következő lépés", noNextAction),
  ].join("\n") || NOTHING_DUE;
  return { dueToday, overdue, pastMaxAge, noNextAction, text };
}

// ── One transition, planned (pure; the DB write is service.applyLeadTransition) ──

export interface LifecycleLead {
  status: string | null;
  attempts: number;
  assignedToId: number | null;
  offerType: string | null;
  /** What the form said they want; the default of offerType. */
  intent?: string | null;
  nextAction: string | null;
  nextDue: Date | null;
  statusEnteredAt: Date | null;
}

/** What the caller supplies with a move. Everything optional; the plan fills defaults. */
export interface TransitionInput {
  ownerId?: number | null;
  nextAction?: string | null;
  nextDue?: Date | null;
  offerType?: OfferType | null;
  lostReason?: LostReason | null;
  lostNote?: string | null;
  recallReason?: RecallReason | null;
  recallDate?: Date | null;
  /** Set by the call planner (cadence); else entering contacting resets to 0. */
  attempts?: number;
  /** Tasks the event itself creates (cadence), before the stage-entry tasks. */
  tasks?: PlannedTask[];
  /** The deadlines of this business; ours when it changed none. */
  rules?: SalesRules;
}

export interface TransitionPlan {
  self: boolean;
  data: {
    status: string;
    statusEnteredAt?: Date;
    attempts?: number;
    assignedToId: number | null;
    nextAction: string | null;
    nextDue: Date | null;
    offerType?: string | null;
    outcome?: "open" | "lost" | "won";
    closedAt?: Date | null;
    lostReason?: string | null;
    lostNote?: string | null;
    recallReason?: string;
    recallDate?: Date;
    demoDoneAt?: Date;
    demoCreditUntil?: Date;
  };
  tasks: PlannedTask[];
}

export const LOST_NOTE_MAX = 500;

/**
 * Rules 2-4 of the spec, pure: the transition must come from the table (caller
 * looked it up), lost needs a code (+ note for other / competitor), recall gets
 * a reason + date, qualified gets an offer_type, and an OPEN lead must leave the
 * move with an owner, a next action and a due date.
 */
export function planTransition(
  lead: LifecycleLead,
  t: LeadTransition,
  input: TransitionInput,
  now: Date,
): TransitionPlan | { error: string } {
  if ((lead.status ?? "new") !== t.from) return { error: `Nem engedélyezett lépés: ${lead.status} → ${t.to}` };
  const self = t.from === t.to;
  const data: TransitionPlan["data"] = {
    status: t.to,
    assignedToId: input.ownerId ?? lead.assignedToId,
    nextAction: null,
    nextDue: null,
  };
  if (!self) data.statusEnteredAt = now;
  if (input.attempts != null) data.attempts = input.attempts;
  else if (t.event === "call_logged") data.attempts = Math.min(MAX_ATTEMPTS, lead.attempts + 1);
  else if (!self && (t.to === "contacting" || t.to === "new")) data.attempts = 0;
  if (data.attempts != null && (data.attempts < 0 || data.attempts > MAX_ATTEMPTS)) return { error: "Érvénytelen próbálkozásszám" };

  if (t.to === "lost") {
    const code = input.lostReason ?? LOST_REASON_BY_EVENT[t.event] ?? null;
    if (!code || !isLostReason(code)) return { error: "Az elvesztés oka kötelező" };
    const note = input.lostNote?.trim() || null;
    if (LOST_REASONS_NEEDING_NOTE.includes(code) && !note) return { error: "Ehhez az okhoz megjegyzés kötelező" };
    Object.assign(data, { outcome: "lost", closedAt: now, lostReason: code, lostNote: note?.slice(0, LOST_NOTE_MAX) ?? null });
  } else if (t.from === "lost") {
    // Reopen: the old closing reason no longer applies (it stays in history / audit).
    Object.assign(data, { outcome: "open", closedAt: null, lostReason: null, lostNote: null });
  } else if (t.to === "won" && !self) {
    // Only an accepted offer gets here (lib/work/accept.ts), and the job is written with it.
    Object.assign(data, { outcome: "won", closedAt: now });
  }

  let recallDate: Date | null = null;
  if (t.to === "recall") {
    const reason = input.recallReason ?? RECALL_REASON_BY_EVENT[t.event] ?? "timing";
    recallDate = input.recallDate ?? recallDefaultDate(reason, now);
    data.recallReason = reason;
    data.recallDate = recallDate;
  }

  if (t.to === "qualified" && !self) {
    // The offer itself sets the type again.
    data.offerType = input.offerType ?? offerTypeOf(lead);
  } else if (input.offerType) {
    data.offerType = input.offerType;
  }

  if (t.to === "demo_done" && !self && t.from !== "recall") {
    data.demoDoneAt = now;
    data.demoCreditUntil = new Date(now.getTime() + DEMO_CREDIT_DAYS * DAY);
  }

  // Nobody answered on the day a pause ended: the next try is planned, and it entered this stage long ago.
  const missedWake = t.from === "recall" && t.event === "call_no_answer";
  const tasks = [...(input.tasks ?? []), ...(self || missedWake ? [] : entryTasks(t.to, t.event, now, { recallDate, rules: input.rules }))];
  const first = [...tasks].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];
  data.nextAction = input.nextAction?.trim() || first?.title || (self ? lead.nextAction : null);
  data.nextDue = input.nextDue ?? first?.dueDate ?? (self ? lead.nextDue : null);

  if (isOpenStage(t.to)) {
    const missing = [
      data.assignedToId == null && "felelős",
      !data.nextAction && "következő lépés",
      !data.nextDue && "határidő",
    ].filter(Boolean);
    if (missing.length) return { error: `Nyitott lead nem maradhat ${missing.join(", ")} nélkül` };
  } else {
    // Closed: nothing is owed any more.
    data.nextAction = null;
    data.nextDue = null;
  }
  return { self, data, tasks };
}

// ── Call outcome → lifecycle event (planCallOutcome reads the table) ──

export const CALL_OUTCOME_EVENT: Record<string, string> = {
  no_answer: "call_no_answer",
  wrong_number: "call_wrong_number",
  not_interested: "call_no_fit",
  disqualified: "call_no_fit",
  callback_requested: "call_not_now",
  meeting_booked: "call_meeting_booked",
  wants_offer: "call_qualified",
};
export const CALL_OUTCOME_LOST_REASON: Record<string, LostReason> = {
  wrong_number: "invalid_contact",
  not_interested: "no_need",
  disqualified: "unqualified",
};
