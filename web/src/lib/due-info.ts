import { budapestDay } from "@/lib/day";
import { isLate } from "@/lib/due";

/** PURE: how far off a next step is, in words, and in which colour: "2 days late", "today", "in 3 days". */
export function dueInfo(due: Date | string | null, now: Date = new Date()): { rel: string; color: string } | null {
  if (!due) return null;
  const d = new Date(due);
  const dayDiff = budapestDay(d) - budapestDay(now);
  if (isLate(d, now)) {
    const hours = Math.floor((now.getTime() - d.getTime()) / 3_600_000);
    return { rel: dayDiff <= -1 ? `${-dayDiff} ${dayDiff === -1 ? "day" : "days"} late` : `${Math.max(hours, 1)} ${hours <= 1 ? "hour" : "hours"} late`, color: "var(--ui-danger-text)" };
  }
  if (dayDiff === 0) return { rel: "today", color: "var(--ui-warning-text)" };
  return { rel: dayDiff === 1 ? "tomorrow" : `in ${dayDiff} days`, color: "var(--ui-text)" };
}
