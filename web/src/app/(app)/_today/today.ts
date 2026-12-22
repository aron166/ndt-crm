// Pure rules of the Ma page: what a row says and which list a thing belongs to.
import { budapestDay, isDayOnly, isLate, type QueueRow } from "../leads/queue/queue-data";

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

/** Late first, the most recent on top (an old backlog must not bury yesterday's call); then what is ahead, soonest first. */
const byDue = (now: Date) => (a: Date | null, b: Date | null): number => {
  const [x, y] = [a, b].map((d) => (d && isLate(d, now) ? 0 : 1));
  if (x !== y) return x - y;
  const diff = (a?.getTime() ?? Infinity) - (b?.getTime() ?? Infinity) || 0;
  return x === 0 ? -diff : diff;
};

/**
 * One person = one row. A lead whose call is booked for later today sits under the calls, not among the due
 * leads; a booked call already missed is simply an overdue lead; any other call task of a lead that is on the
 * page is that row's button. Every remaining call task keeps its own row, so nothing due can vanish.
 */
export function buildToday(
  input: { leads: TodayLead[]; callbacks: TodayCallback[] }, now: Date,
): { leads: TodayLead[]; callbacks: TodayCallback[] } {
  const order = byDue(now);
  const upcoming = new Set(input.callbacks.filter((c) => c.booked && !isLate(c.due, now)).map((c) => c.leadId));
  const leads = input.leads.filter((l) => !upcoming.has(l.id)).sort((a, b) => order(a.nextDue, b.nextDue));
  const listed = new Set<number>(leads.map((l) => l.id));
  const callbacks: TodayCallback[] = [];
  for (const c of [...input.callbacks].sort((a, b) => Number(b.booked) - Number(a.booked) || order(a.due, b.due))) {
    if (c.leadId != null) {
      if (listed.has(c.leadId)) continue;
      listed.add(c.leadId);
    }
    callbacks.push(c);
  }
  return { leads, callbacks: callbacks.sort((a, b) => order(a.due, b.due)) };
}

const hour = (d: Date) => new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", hour: "numeric", minute: "2-digit" }).format(d);

/** Minutes before an agreed time when that call takes the large sheet, whatever else is late. */
const BOOKED_SOON_MIN = 30;

/** The order calls are made in: an agreed time that is near goes first, then the due leads, then the other calls. */
export function callOrder(leads: TodayLead[], callbacks: TodayCallback[], now: Date): (TodayLead | TodayCallback)[] {
  const soon = callbacks.filter((c) => c.booked && !isDayOnly(c.due) && c.due >= now && c.due.getTime() - now.getTime() <= BOOKED_SOON_MIN * 60_000);
  return [...soon, ...leads, ...callbacks.filter((c) => !soon.includes(c))];
}

/** "3 napja késik", "tegnap óta késik", "ma 9:00, késik", "ma 14:30", "holnap 9:00", "jan. 15. 9:00". PROPOSAL copy. */
export function dueLabel(due: Date, now: Date, dayOnly = false): { text: string; late: boolean } {
  const days = budapestDay(now) - budapestDay(due);
  if (days > 1) return { text: `${days} napja késik`, late: true };
  if (days === 1) return { text: "tegnap óta késik", late: true };
  const noHour = dayOnly || isDayOnly(due);
  if (days < 0) {
    const day = days === -1 ? "holnap" : new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric" }).format(due);
    return { text: noHour ? day : `${day} ${hour(due)}`, late: false };
  }
  if (noHour) return { text: "ma", late: false };
  const time = hour(due);
  const late = due < now;
  return { text: late ? `ma ${time}, késik` : `ma ${time}`, late };
}
