// Pure rules of the Ma page: what a row says and which list a thing belongs to.
import { budapestDay, type QueueRow } from "../leads/queue/queue-data";

export interface TodayLead extends QueueRow { asked: string | null }
export interface TodayCallback { taskId: number; due: Date; lead: TodayLead }
export interface TodayTask {
  id: number; title: string; type: string | null; due: Date; leadId: number | null; context: string | null;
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

const byDue = (a: Date | null, b: Date | null) => (a?.getTime() ?? Infinity) - (b?.getTime() ?? Infinity);

/**
 * One thing to do = one row. A lead whose call is booked for later today sits under the booked calls, not
 * among the due leads; a booked call already missed is simply an overdue lead; a "call" task of a lead that
 * is on the page is that row's button, so it is not listed again.
 */
export function buildToday(
  input: { leads: TodayLead[]; callbacks: TodayCallback[]; tasks: TodayTask[] }, now: Date,
): { leads: TodayLead[]; callbacks: TodayCallback[]; tasks: TodayTask[] } {
  const upcoming = new Set(input.callbacks.filter((c) => c.due >= now).map((c) => c.lead.id));
  const leads = input.leads.filter((l) => !upcoming.has(l.id)).sort((a, b) => byDue(a.nextDue, b.nextDue));
  const listed = new Set(leads.map((l) => l.id));
  const callbacks = input.callbacks.filter((c) => !listed.has(c.lead.id)).sort((a, b) => byDue(a.due, b.due));
  for (const c of callbacks) listed.add(c.lead.id);
  const tasks = input.tasks
    .filter((t) => !(t.type === "call" && t.leadId != null && listed.has(t.leadId)))
    .sort((a, b) => byDue(a.due, b.due));
  return { leads, callbacks, tasks };
}

/** "3 napja késik", "tegnap óta késik", "ma 9:00, késik", "ma 14:30". PROPOSAL copy. */
export function dueLabel(due: Date, now: Date, dayOnly = false): { text: string; late: boolean } {
  const days = budapestDay(now) - budapestDay(due);
  if (days > 1) return { text: `${days} napja késik`, late: true };
  if (days === 1) return { text: "tegnap óta késik", late: true };
  if (dayOnly) return { text: "ma", late: false };
  const time = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", hour: "numeric", minute: "2-digit" }).format(due);
  const late = due < now;
  return { text: late ? `ma ${time}, késik` : `ma ${time}`, late };
}
