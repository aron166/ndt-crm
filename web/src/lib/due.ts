// PURE: when a next step falls and how to say it. No database, so the board (a client component) can use it too.
import { budapestDay, isDayOnly } from "@/lib/day";

/** Late: its moment has passed, or its whole day when no hour was given. */
export function isLate(due: Date, now: Date): boolean {
  return isDayOnly(due) ? budapestDay(due) < budapestDay(now) : due < now;
}

const hour = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" }).format(d);
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", month: "short", day: "numeric" });

/** "3 days late", "1 day late", "today 09:00, late", "today 14:30", "tomorrow 09:00", "15 Jan 09:00". */
export function dueLabel(due: Date, now: Date, dayOnly = false): { text: string; late: boolean } {
  const days = budapestDay(now) - budapestDay(due);
  if (days > 0) return { text: `${days} ${days === 1 ? "day" : "days"} late`, late: true };
  const noHour = dayOnly || isDayOnly(due);
  if (days < 0) {
    const day = days === -1 ? "tomorrow" : date.format(due);
    return { text: noHour ? day : `${day} ${hour(due)}`, late: false };
  }
  if (noHour) return { text: "today", late: false };
  const late = due < now;
  return { text: `today ${hour(due)}${late ? ", late" : ""}`, late };
}
