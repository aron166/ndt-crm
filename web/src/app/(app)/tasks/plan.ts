import { whenOfTask, type TaskWhen } from "@/lib/due";
import { pageParts } from "@/lib/page-parts";
import { ownerId } from "@/lib/whose";
import { bucketOf, buckets, isIn, type Bucket } from "./days";
import { isOver, OPEN } from "./labels";

// PURE: which tasks a page of the list shows, and in what order. What is not over is planned here, from its marks; what is over only
// grows, so the database counts it and cuts its page. The counts of the band, the views, the groups and the board are the same ones.

export interface TaskMark extends TaskWhen { id: number; status: string; assignedToId: number | null }
export type TaskView = "open" | "done" | "all";
export interface TaskAsk { view: TaskView; /** Only of what is open. */ due: Bucket | "week" | null; /** A user, "none" for nobody's, or everybody's. */ owner: string }
/** How many of the asked owner's are over. */
export interface OverCounts { done: number; cancelled: number }

export const readView = (status: string | undefined): TaskView => (status === "done" || status === "all" ? status : "open");

/** The group a task stands in: its day while it is open, then "done" or "cancelled". */
export const groupOf = (t: TaskWhen & { status: string }, now: Date): string => (isOver(t.status) ? t.status : bucketOf(t, now));

/** `live`: everybody's that are not over. */
export function planTasks(live: readonly TaskMark[], over: OverCounts, ask: TaskAsk, now: Date, page: number, size: number) {
  const whose = ownerId(ask.owner), order = buckets(now).map((b) => b.key);
  const theirs = live.filter((t) => whose === undefined || t.assignedToId === whose).map((t) => ({ id: t.id, status: t.status, task: t, group: bucketOf(t, now), at: whenOfTask(t).at?.getTime() ?? -t.id }));
  const open = theirs.filter((t) => OPEN.includes(t.status)), many = (wanted: Bucket | "week") => open.filter((t) => isIn(t.group, wanted)).length;
  const listed = ask.view === "done" ? [] : (ask.view === "open" ? open : theirs).filter((t) => isIn(t.group, ask.due))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.at - b.at || b.id - a.id);
  const done = ask.view === "open" || ask.due ? 0 : over.done, cancelled = ask.view === "all" && !ask.due ? over.cancelled : 0;
  const cut = pageParts(page, size, [listed.length, done, cancelled]), [here, ...rest] = cut.parts;
  const groups: Record<string, number> = { ...(done && { done }), ...(cancelled && { cancelled }) };
  for (const t of listed) groups[t.group] = (groups[t.group] ?? 0) + 1;
  const working = listed.filter((t) => t.status === "in_progress").length;
  return {
    ids: listed.slice(here.skip, here.skip + here.take).map((t) => t.id), done: rest[0], cancelled: rest[1], page: cut.page, total: cut.total, groups,
    /** What each column of the board holds over all pages. One day shows only what is open on it. */
    columns: { created: listed.length - working, in_progress: working, done: ask.due ? 0 : over.done, cancelled },
    open: open.map((t) => t.task),
    counts: { open: open.length, week: many("week"), late: many("late"), done: over.done, all: theirs.length + over.done + over.cancelled },
  };
}
