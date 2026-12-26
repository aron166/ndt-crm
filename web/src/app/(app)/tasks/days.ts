import { budapestDay, wholeDay } from "@/lib/day";
import { dueLabel, isLate, whenOfTask, type TaskWhen } from "@/lib/due";
import type { DotDay } from "@/components/frame/DotDays";

// PURE: on which day a task falls, for the dots of the band, the filter in the address and the groups of the list: one rule for all
// three, so the numbers always agree. What is late is decided in lib/due.ts.

/** "late", "today", a day ("2026-12-28") for the six days after, "later", or "none" without a date. */
export type Bucket = string;
export const DAYS_AHEAD = 6;
const DAY = 86_400_000;
const utc = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o });
const SHORT = utc({ weekday: "short" }), LONG = utc({ weekday: "long" }), NUMBER = utc({ day: "numeric" });
const dateOf = (day: number) => new Date(day * DAY);
const keyOf = (day: number) => dateOf(day).toISOString().slice(0, 10);

export function bucketOf(t: TaskWhen, now: Date): Bucket {
  const { at, agreed } = whenOfTask(t);
  if (!at) return "none";
  if (isLate(at, now, !agreed)) return "late";
  const ahead = budapestDay(at) - budapestDay(now);
  return ahead === 0 ? "today" : ahead <= DAYS_AHEAD ? keyOf(budapestDay(at)) : "later";
}

/** The buckets in their order, and what each is called over a dot and over a group. */
export function buckets(now: Date): { key: Bucket; short: string; long: string }[] {
  const today = budapestDay(now);
  const ahead = Array.from({ length: DAYS_AHEAD }, (_, i) => {
    const d = dateOf(today + i + 1), name = `${LONG.format(d)} ${NUMBER.format(d)}`;
    return { key: keyOf(today + i + 1), short: SHORT.format(d), long: i === 0 ? `Tomorrow, ${name}` : name };
  });
  return [{ key: "late", short: "Late", long: "Late" }, { key: "today", short: "Today", long: "Today" }, ...ahead, { key: "later", short: "Later", long: "Later" }, { key: "none", short: "No date", long: "No due date" }];
}

/** The dots. Those without a date only when there is one. */
export function dotDays(tasks: TaskWhen[], now: Date, href: (key: Bucket) => string): DotDay[] {
  const at = tasks.map((t) => bucketOf(t, now));
  return buckets(now).map((b) => ({ key: b.key, label: b.short, count: at.filter((k) => k === b.key).length, late: b.key === "late", href: href(b.key) }))
    .filter((d) => d.key !== "none" || d.count > 0);
}

/** What the address asks for: a bucket, "week" (today and the six days after), or null for everything. The older words still work. */
export function readDue(asked: string | undefined, now: Date): Bucket | "week" | null {
  if (asked === "overdue") return "late";
  return asked === "week" || buckets(now).some((b) => b.key === asked) ? asked! : null;
}
export const isIn = (at: Bucket, wanted: Bucket | "week" | null): boolean => wanted === null || (wanted === "week" ? !["late", "later", "none"].includes(at) : at === wanted);

/** "tomorrow 09:00", "2 days late", "09:00, late". An hour of today nobody agreed is not late yet. Null: it has no date. */
export function whenDue(t: TaskWhen, now: Date): { text: string; late: boolean } | null {
  const { at, agreed } = whenOfTask(t);
  if (!at) return null;
  const { text } = dueLabel(at, now);
  return isLate(at, now, !agreed) ? { text: text.replace(/^today /, ""), late: true } : { text: text.replace(", late", ""), late: false };
}

/** The day as a date field holds it: the one in Budapest, also for an hour just after midnight. */
export const dateValue = (at: Date | string | null | undefined): string => (at ? wholeDay(new Date(at)).toISOString().slice(0, 10) : "");

/** "Follow up the offer: Kiss Anna" without the name, when the row says whose it is anyway. */
export function withoutName(title: string, names: (string | null | undefined)[]): string {
  for (const n of names) if (n && title.length > n.length + 2 && title.endsWith(`: ${n}`)) return title.slice(0, -n.length - 2);
  return title;
}
