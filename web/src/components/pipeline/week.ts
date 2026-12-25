import { budapestDay } from "@/lib/day";
import { isLate } from "@/lib/due";

export interface WeekDay { key: string; label: string; count: number; late?: true }

const name = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", weekday: "short" });

/** PURE: how many next steps are late, and how many fall on each of the coming days. */
export function weekOf(due: (Date | null)[], now: Date, days = 6): WeekDay[] {
  const today = budapestDay(now);
  const out: WeekDay[] = [{ key: "late", label: "Late", count: 0, late: true }];
  for (let i = 0; i < days; i++) out.push({ key: String(i), label: i === 0 ? "Today" : name.format(new Date(now.getTime() + i * 86_400_000)), count: 0 });
  for (const d of due) {
    if (!d) continue;
    if (isLate(d, now)) out[0].count++;
    else { const day = out[budapestDay(d) - today + 1]; if (day) day.count++; }
  }
  return out;
}
