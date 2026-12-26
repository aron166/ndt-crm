// Pure rules of what is due: what a row says and which list a thing belongs to.
import { isDayOnly } from "@/lib/day";
import { isLate, isLongOverdue } from "@/lib/due";
import type { QueueRow } from "../leads/queue/queue-data";

export { dueLabel } from "@/lib/due";

export interface TodayLead extends QueueRow { asked: string | null }
/** A call task. `booked`: someone agreed the time (callback tag). `lead` is who to dial, also for a call with no lead. */
export interface TodayCallback {
  taskId: number; due: Date; lead: TodayLead; leadId: number | null; booked: boolean; title: string; href: string;
}

const ASKED_MAX = 180;
/** Form slugs ("service_concrete") are codes, not the customer's words. */
const SLUG = /^[a-z0-9]+(_[a-z0-9]+)+$/;

/** What the customer asked, short enough to read before dialling: their message, else the topic they picked. */
export function askedText(l: {
  message: string | null; serviceInterest: string | null; subject: string | null; customFields: unknown;
}): string | null {
  const whyHot = (l.customFields as { explee?: { whyHot?: unknown } } | null)?.explee?.whyHot;
  for (const c of [l.message, l.serviceInterest, l.subject, whyHot]) {
    const text = typeof c === "string" ? c.replace(/\s+/g, " ").trim() : "";
    if (!text || SLUG.test(text)) continue;
    if (text.length <= ASKED_MAX) return text;
    const cut = text.slice(0, ASKED_MAX);
    const space = cut.lastIndexOf(" ");
    return `${cut.slice(0, space > ASKED_MAX / 2 ? space : ASKED_MAX).replace(/[\s,.;:]+$/, "")}…`;
  }
  return null;
}

/** Steps of an opportunity nobody has to phone for: an offer to write, a demo to prepare or a yes to confirm, a demo or a visit to hold. The stored words are Hungarian. */
const OFFER = /^ajánlat (összeállítás|készítés)/i;
const DESK = /^(demó előkészítés|elfogadta az ajánlatot)/i;
const VISIT = /^(demó|helyszíni munka)$/i;
export const stepType = (step: string | null): "offer" | "task" | "visit" | "call" => {
  const t = step?.trim() ?? "";
  return OFFER.test(t) ? "offer" : DESK.test(t) ? "task" : VISIT.test(t) ? "visit" : "call";
};

/** Late ones first, then what is ahead today, then the old backlog; in each the one that waits longest on top, as in Sales. */
const byDue = (now: Date) => (a: TodayLead | TodayCallback, b: TodayLead | TodayCallback): number => {
  const place = (c: TodayLead | TodayCallback) => (isLongOverdue(dueOf(c), now) ? 2 : isLateCall(c, now) ? 0 : 1);
  return place(a) - place(b) || (dueOf(a)?.getTime() ?? Infinity) - (dueOf(b)?.getTime() ?? Infinity) || 0;
};
const dueOf = (c: TodayLead | TodayCallback) => ("taskId" in c ? c.due : c.nextDue);
/** The hour of a call task counts only when somebody agreed it. */
function isLateCall(c: TodayLead | TodayCallback, now: Date): boolean {
  const due = dueOf(c);
  return due != null && isLate(due, now, "taskId" in c && !c.booked);
}

/** What a limit keeps: `late` begins with this week's, the oldest on top, and goes on with the backlog from its newest end. */
export function dueFirst<T extends { due: Date }>(marks: T[], midnight: Date, now: Date): { today: T[]; late: T[] } {
  const sorted = marks.toSorted((a, b) => a.due.getTime() - b.due.getTime()), late = sorted.filter((m) => m.due < midnight);
  return {
    today: sorted.filter((m) => m.due >= midnight),
    late: [...late.filter((m) => !isLongOverdue(m.due, now)), ...late.filter((m) => isLongOverdue(m.due, now)).reverse()],
  };
}

/**
 * One person = one row, as long as the step of the lead is a call. One whose call is booked for later today sits under
 * the calls, not among the due leads, unless its own step is late already: then both stand here, two things to do. A
 * booked call already missed is simply an overdue lead; any other call task of a lead that is on the page is that row's
 * button. A step that is no call (an offer to write, a visit) has no such button: the call keeps a row beside it. So does
 * every remaining call task, one for each lead: nothing due can vanish.
 */
export function buildToday(
  input: { leads: TodayLead[]; callbacks: TodayCallback[] }, now: Date,
): { leads: TodayLead[]; callbacks: TodayCallback[] } {
  const order = byDue(now);
  const isAhead = (c: TodayCallback) => c.booked && !isLate(c.due, now);
  const upcoming = new Set(input.callbacks.filter(isAhead).map((c) => c.leadId));
  const isCall = (l: TodayLead) => stepType(l.nextAction) === "call";
  const leads = input.leads.filter((l) => !isCall(l) || !upcoming.has(l.id) || isLateCall(l, now)).sort(order);
  const listed = new Set<number>(leads.filter(isCall).map((l) => l.id)), called = new Set<number>();
  const callbacks: TodayCallback[] = [];
  for (const c of [...input.callbacks].sort((a, b) => Number(b.booked) - Number(a.booked) || order(a, b))) {
    if (c.leadId != null) {
      if (called.has(c.leadId) || (listed.has(c.leadId) && !isAhead(c))) continue;
      called.add(c.leadId);
    }
    callbacks.push(c);
  }
  return { leads, callbacks: callbacks.sort(order) };
}

/** Minutes before an agreed time when that call takes the large sheet, whatever else is late. */
const BOOKED_SOON_MIN = 30;

/** The order calls are made in: an agreed time that is near goes first, then every other call as byDue has it. */
export function callOrder(leads: TodayLead[], callbacks: TodayCallback[], now: Date): (TodayLead | TodayCallback)[] {
  const soon = callbacks.filter((c) => c.booked && !isDayOnly(c.due) && c.due >= now && c.due.getTime() - now.getTime() <= BOOKED_SOON_MIN * 60_000);
  return [...soon, ...[...leads, ...callbacks.filter((c) => !soon.includes(c))].sort(byDue(now))];
}
