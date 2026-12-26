import { budapestDay } from "@/lib/day";
import { isLate } from "@/lib/due";

export const DAY_KEYS = ["late", "today", "mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type DayKey = (typeof DAY_KEYS)[number];
export const isDayKey = (s: unknown): s is DayKey => (DAY_KEYS as readonly unknown[]).includes(s);
export interface WeekDay { key: DayKey; label: string; count: number; late?: true }

/** Today and the five days after it. */
const DAYS = 6;
const name = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", weekday: "short" });

/** PURE: the day of the strip a next step falls on. Null: it has no date, or a later one. */
export function dayOf(due: Date | null, now: Date): DayKey | null {
  if (!due) return null;
  if (isLate(due, now)) return "late";
  const ahead = budapestDay(due) - budapestDay(now);
  return ahead === 0 ? "today" : ahead > 0 && ahead < DAYS ? (name.format(due).toLowerCase() as DayKey) : null;
}

/** PURE: how many next steps are late, and how many fall on each of the coming days. Counts exactly what dayOf() finds for that day. */
export function weekOf(due: (Date | null)[], now: Date): WeekDay[] {
  const counts = Map.groupBy(due, (d) => dayOf(d, now));
  const of = (key: DayKey, label: string) => ({ key, label, count: counts.get(key)?.length ?? 0 });
  const noon = (budapestDay(now) + 0.5) * 86_400_000; // of the Budapest day: a day more never skips one when the clocks change
  return [
    { ...of("late", "Late"), late: true }, of("today", "Today"),
    ...Array.from({ length: DAYS - 1 }, (_, i) => { const label = name.format(new Date(noon + (i + 1) * 86_400_000)); return of(label.toLowerCase() as DayKey, label); }),
  ];
}
