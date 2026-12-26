import { bucketOf, buckets, isDue, type Bucket } from "./days";
import { isOver, OPEN } from "./labels";

// PURE: which tasks a page of the list shows, and in what order. The counts of the band, the views and the groups come from the same rows.

export interface TaskMark { id: number; dueDate: Date | null; status: string; completedAt: Date | null; owner: { id: number; name: string } | null }
export type TaskView = "open" | "done" | "all";
export interface TaskAsk { view: TaskView; due: Bucket | "week" | null; /** A user, "none" for nobody's, or everybody's. */ owner: string }

export const readView = (status: string | undefined): TaskView => (status === "done" || status === "all" ? status : "open");
const inView = (t: TaskMark, view: TaskView) => (view === "all" ? true : view === "done" ? t.status === "done" : OPEN.includes(t.status));
const isOf = (t: TaskMark, owner: string) => !owner || (owner === "none" ? !t.owner : String(t.owner?.id) === owner);

/** The group a task stands in: its day while it is open, then "done" or "cancelled". */
export const groupOf = (t: Pick<TaskMark, "dueDate" | "status">, now: Date): string => (isOver(t.status) ? t.status : bucketOf(t.dueDate, now));

export function planTasks(all: readonly TaskMark[], ask: TaskAsk, now: Date) {
  const theirs = all.filter((t) => isOf(t, ask.owner)), open = theirs.filter((t) => inView(t, "open"));
  const order = [...buckets(now).map((b) => b.key), "done", "cancelled"];
  // Open ones by their time, what is over with the latest on top.
  const time = (t: TaskMark) => (isOver(t.status) ? -(t.completedAt?.getTime() ?? t.id) : t.dueDate?.getTime() ?? -t.id);
  const shown = theirs.filter((t) => inView(t, ask.view) && isDue(t.dueDate, ask.due, now))
    .map((t) => ({ id: t.id, group: groupOf(t, now), at: time(t) }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.at - b.at || b.id - a.id);
  const groups: Record<string, number> = {};
  for (const t of shown) groups[t.group] = (groups[t.group] ?? 0) + 1;
  const owners = [...new Map(all.flatMap((t) => (t.owner ? [[t.owner.id, t.owner.name] as const] : [])))].map(([id, name]) => ({ value: String(id), label: name })).sort((a, b) => a.label.localeCompare(b.label, "hu"));
  return {
    ids: shown.map((t) => t.id), groups, owners, openDues: open.map((t) => t.dueDate),
    counts: { open: open.length, week: open.filter((t) => isDue(t.dueDate, "week", now)).length, done: theirs.filter((t) => inView(t, "done")).length, all: theirs.length, late: open.filter((t) => isDue(t.dueDate, "late", now)).length },
  };
}
