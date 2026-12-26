// PURE: when a step falls, whether it is late, and how to say it. No database, so client components can use it too.
import { budapestDay, isDayOnly, wholeDay } from "@/lib/day";
import { PAUSED } from "@/lib/leads/kinds";

/**
 * The one rule for late, on every screen: an hour somebody agreed (a call back, a meeting) is late once it has passed, everything
 * else from the next day in Budapest. `dayOnly`: there is an hour, but nobody agreed it (a rule or a habit put it there).
 */
export function isLate(due: Date, now: Date, dayOnly = false): boolean {
  return dayOnly || isDayOnly(due) ? budapestDay(due) < budapestDay(now) : due < now;
}

export interface TaskWhen { type?: string | null; dueDate: Date | null; startsAt?: Date | null; setMembership?: string[] | null }
/** On the tasks where the customer agreed the hour. The same word as CALLBACK_TAG, which lives beside server code. */
const AGREED_TAG = "callback";
/** The moment a task is for, and whether its hour was agreed: that of a meeting with a time and of a call back. */
export function whenOfTask(t: TaskWhen): { at: Date | null; agreed: boolean } {
  if (t.type === "meeting" && t.startsAt) return { at: t.startsAt, agreed: true };
  return { at: t.dueDate, agreed: t.type === "call" && (t.setMembership?.includes(AGREED_TAG) ?? false) };
}

/** That moment as one date: with its hour only when it was agreed, else the day alone. */
export function dueOfTask(t: TaskWhen): Date | null {
  const { at, agreed } = whenOfTask(t);
  return at && (agreed ? at : wholeDay(at));
}

export interface StepOn { status: string | null; nextDue: Date | null; recallDate: Date | null }
/**
 * When the next step of an opportunity falls. A paused one waits for the day it is taken up again. The hour stays only when it was
 * agreed (`agreed`: the moments of its open call backs and booked meetings); else a rule put it there, and only the day is left.
 */
export function stepDue(l: StepOn, agreed?: ReadonlySet<number>): Date | null {
  const at = l.status === PAUSED ? l.recallDate ?? l.nextDue : l.nextDue;
  return at && (agreed?.has(at.getTime()) ? at : wholeDay(at));
}

const LONG_DAYS = 7;
/** Late for more than a week: it stands after this week's steps, so an old backlog never buries them. */
export const isLongOverdue = (due: Date | null, now: Date): boolean => due != null && budapestDay(now) - budapestDay(due) > LONG_DAYS;

const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", month: "short", day: "numeric" });

/** "3 days late", "1 day late", "today 09:00, late", "today 14:30", "tomorrow 09:00", "15 Jan 09:00". `dayOnly`: the hour is not said. */
export function dueLabel(due: Date, now: Date, dayOnly = false): { text: string; late: boolean } {
  const days = budapestDay(now) - budapestDay(due), late = isLate(due, now, dayOnly);
  if (days > 0) return { text: `${days} ${days === 1 ? "day" : "days"} late`, late };
  const noHour = dayOnly || isDayOnly(due);
  if (days < 0) {
    const day = days === -1 ? "tomorrow" : date.format(due);
    return { text: noHour ? day : `${day} ${hour.format(due)}`, late };
  }
  return { text: noHour ? "today" : `today ${hour.format(due)}${late ? ", late" : ""}`, late };
}
