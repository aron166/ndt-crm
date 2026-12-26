import { budapestDay, isDayOnly } from "@/lib/day";

/** PURE: how far off a next step is, in words, and in which colour: "2 days late", "today", "in 3 days". */
export function dueInfo(due: Date | string | null, now: Date = new Date()): { rel: string; color: string } | null {
  if (!due) return null;
  const d = new Date(due);
  const ms = d.getTime() - now.getTime();
  const dayDiff = budapestDay(d) - budapestDay(now);
  if (ms < 0 && !(dayDiff === 0 && isDayOnly(d))) {
    const hours = Math.floor(-ms / 3_600_000);
    return { rel: dayDiff <= -1 ? `${-dayDiff} ${dayDiff === -1 ? "day" : "days"} late` : `${Math.max(hours, 1)} ${hours <= 1 ? "hour" : "hours"} late`, color: "var(--ui-danger-text)" };
  }
  if (dayDiff === 0) return { rel: "today", color: "var(--ui-warning-text)" };
  return { rel: dayDiff === 1 ? "tomorrow" : `in ${dayDiff} days`, color: "var(--ui-text)" };
}
