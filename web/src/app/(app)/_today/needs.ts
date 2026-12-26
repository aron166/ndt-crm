// PURE: the one list "what needs you", in groups. What is due and in which order the calls are made is decided in today.ts.
import { isDayOnly, wholeDay } from "@/lib/day";
import { dueLabel, isLongOverdue } from "@/lib/due";
import { en } from "@/lib/en";
import type { WorkRow } from "@/lib/work/read";
import { whatIs } from "@/lib/work/work";
import { callOrder, type TodayCallback, type TodayLead } from "./today";

export interface TodayTask {
  id: number; title: string; type: string | null; due: Date; startsAt: Date | null; context: string | null; href: string;
  leadId: number | null; companyId: number | null; personId: number | null;
}
export type Verb = { do: "call"; phone: string | null } | { do: "done"; task: TodayTask } | { do: "open"; label: string };
export interface Need {
  key: string; href: string; name: string; what: string | null; /** More of it, for whoever points at the row. */ about?: string; amount: number | null; verb: Verb;
  at: Date | null; when: string; late: boolean;
}
/** The call on the large place says more: whom to ask for, where, and what they wrote. */
export interface NextUp extends Need { lead: TodayLead }
export interface Needs { next: NextUp | null; calls: Need[]; /** Calls late for more than a week. */ old: Need[]; booked: Need[]; also: Need[] }

/** Steps of an opportunity nobody has to phone for: an offer to write, a demo to prepare or a yes to confirm, a demo or a visit to hold. The stored words are Hungarian. */
const OFFER = /^ajánlat (összeállítás|készítés)/i;
const DESK = /^(demó előkészítés|elfogadta az ajánlatot)/i;
const VISIT = /^(demó|helyszíni munka)$/i;
export const stepType = (step: string | null): "offer" | "task" | "visit" | "call" => {
  const t = step?.trim() ?? "";
  return OFFER.test(t) ? "offer" : DESK.test(t) ? "task" : VISIT.test(t) ? "visit" : "call";
};

/** "Visszahívás: Minta Kft." beside "Minta Kft." says the name twice. */
export function withoutName(title: string, ...names: (string | null)[]): string {
  const name = names.find((n) => n && title.endsWith(`: ${n}`));
  return name ? title.slice(0, -name.length - 2) : title;
}

/** In a list of one day "today" before an hour says nothing. `agreed`: false = the hour is only our own wish, so it is not said, and not late before the next day. */
export function whenOf(due: Date | null, now: Date, agreed = true): { when: string; late: boolean } {
  if (!due) return { when: "", late: false };
  const { text, late } = dueLabel(due, now, !agreed);
  return { when: text.replace(/^today (?=\d)/, ""), late };
}

/** A late bill is the step of a job that is not done yet, too: "Check the payment, book a time tomorrow". */
export const isPayment = (step: string | null) => step?.startsWith("Check the payment") ?? false;
const JOB_VERB: Record<string, string> = { "Send the invoice": "Invoice", "Book a time": "Book" };
const jobVerb = (step: string | null) => (isPayment(step) ? "Mark paid" : JOB_VERB[step ?? ""] ?? "Open");
const byTime = (a: Need, b: Need) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0);

export function needsOf(t: { leads: TodayLead[]; callbacks: TodayCallback[]; jobs: WorkRow[]; tasks: TodayTask[] }, amounts: Map<number, number | null>, now: Date): Needs {
  const calls: NextUp[] = [], booked: Need[] = [], also: Need[] = [];
  const steps = new Map<number, { what: string; at: number | undefined }>();
  for (const c of callOrder(t.leads, t.callbacks, now)) {
    if ("taskId" in c) {
      const row = { key: `c${c.taskId}`, href: c.href, name: en(c.lead.name), what: en(withoutName(c.title, c.lead.name, c.lead.personName)), amount: (c.leadId != null && amounts.get(c.leadId)) || null, at: c.due, ...whenOf(c.due, now, c.booked), lead: c.lead };
      calls.push({ ...row, verb: { do: "call", phone: c.lead.phone } });
      continue;
    }
    const type = stepType(c.nextAction);
    const row = { key: `l${c.id}`, href: `/leads/${c.id}?from=ma`, name: en(c.name), what: c.nextAction && en(c.nextAction), amount: amounts.get(c.id) ?? null, at: c.nextDue, ...whenOf(c.nextDue, now), lead: c };
    if (type === "call") { calls.push({ ...row, verb: { do: "call", phone: c.phone } }); continue; }
    steps.set(c.id, { what: c.nextAction!.trim(), at: c.nextDue?.getTime() });
    const ahead = type === "visit" && c.nextDue && !row.late && !isDayOnly(c.nextDue);
    (ahead ? booked : also).push({ ...row, verb: { do: "open", label: "Open" } });
  }
  const [next = null, ...others] = calls;
  const agreed = new Set(t.callbacks.filter((c) => c.booked).map((c) => `c${c.taskId}`));
  const rest: Need[] = [], old: Need[] = [];
  for (const c of others) (agreed.has(c.key) && !c.late ? booked : isLongOverdue(c.at, now) ? old : rest).push(c);

  for (const w of t.jobs) {
    const row = { key: `w${w.id}`, href: `/work/${w.id}`, name: w.customer, what: w.step ?? whatIs(w.title, w.kind), about: whatIs(w.title, w.kind), amount: w.net || null, at: w.due, ...whenOf(w.due, now) };
    (w.due && !isDayOnly(w.due) && !row.late ? booked : also).push({ ...row, verb: { do: "open", label: jobVerb(w.step) } });
  }
  for (const k of t.tasks) {
    // The step of the opportunity stands here already; its own task, or the visit it waits for, would be the same line again.
    const step = k.leadId != null ? steps.get(k.leadId) : undefined;
    if (step && (`${k.title}: `.startsWith(`${step.what}: `) || (k.type === "meeting" && k.startsAt?.getTime() === step.at))) continue;
    const at = k.type === "meeting" && k.startsAt ? k.startsAt : k.due, hour = at === k.startsAt;
    const row = { key: `t${k.id}`, href: k.href, name: k.context ? en(k.context) : en(k.title), what: k.context && en(withoutName(k.title, k.context)), amount: null, at, ...(hour ? whenOf(at, now) : whenOf(wholeDay(at), now)) };
    // A step of a customer is done on their page, which asks for the one after it.
    const verb: Verb = hour || !k.href.startsWith("/tasks/") ? { do: "open", label: "Open" } : { do: "done", task: k };
    (hour && !row.late ? booked : also).push({ ...row, verb });
  }
  return { next, calls: rest, old, booked: booked.sort(byTime), also: also.sort((a, b) => Number(b.late) - Number(a.late) || byTime(a, b)) };
}

/** Never fewer than all late ones, but of an old backlog and of the others the first eight. */
const OTHERS_SHOWN = 8;
export function shownOf(rows: Need[], all: boolean, backlog = false): { rows: Need[]; more: number } {
  if (all) return { rows, more: 0 };
  let others = 0;
  const shown = rows.filter((r) => (r.late && !backlog) || ++others <= OTHERS_SHOWN);
  // A link to one more row takes the place of that row.
  return rows.length - shown.length <= 1 ? { rows, more: 0 } : { rows: shown, more: rows.length - shown.length };
}
