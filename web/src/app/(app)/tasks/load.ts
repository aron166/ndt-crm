import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { ownerId } from "@/lib/whose";
import { OVER } from "./labels";
import { planTasks, type TaskAsk } from "./plan";
import type { TaskRow } from "./task-row";

export const PAGE_SIZE = 100;
/** Beside what is open the board shows only the newest of what is done. */
const BOARD_DONE = 50;

const ROW = {
  id: true, title: true, type: true, category: true, status: true, dueDate: true, startsAt: true, completedAt: true, bookingKind: true, setMembership: true, estimatedMinutes: true, description: true,
  companyId: true, personId: true, leadId: true, parentTaskId: true,
  company: { select: { id: true, name: true } }, person: { select: { id: true, firstName: true, lastName: true } }, assignedTo: { select: { id: true, name: true } }, _count: { select: { subTasks: true } },
} satisfies Prisma.TaskSelect;

/** Everybody's own tasks, no subtasks. The call of a reply that waits for a check is not owed yet (the same rule counts the late ones in lib/late). */
const scope = async (tenantId: number) => ({ tenantId, parentTaskId: null, AND: [notHeldContact(await doNotCallIds(tenantId))] }) satisfies Prisma.TaskWhereInput;
/** What is over, the last one first. */
const over = (where: Prisma.TaskWhereInput, status: string, { skip, take }: { skip: number; take: number }): Promise<TaskRow[]> =>
  take === 0 ? Promise.resolve([]) : db.task.findMany({ where: { ...where, status }, select: ROW, orderBy: [{ completedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }], skip, take });

/** One page of the list with every count that stands around it. Only what is not over is read as a whole, and of that only its marks. */
export async function loadTasks(tenantId: number, ask: TaskAsk, page: number, now: Date) {
  const everyones = await scope(tenantId), theirs = { ...everyones, assignedToId: ownerId(ask.owner) };
  const [marks, byStatus, owners] = await Promise.all([
    db.task.findMany({ where: { ...everyones, status: { notIn: OVER } }, select: { id: true, type: true, status: true, dueDate: true, startsAt: true, setMembership: true, assignedToId: true } }),
    db.task.groupBy({ by: ["status"], where: { ...theirs, status: { in: OVER } }, _count: { _all: true } }),
    db.user.findMany({ where: { assignedTasks: { some: everyones } }, select: { id: true, name: true } }),
  ]);
  const count = (status: string) => byStatus.find((x) => x.status === status)?._count._all ?? 0;
  const { ids, done, cancelled, ...plan } = planTasks(marks, { done: count("done"), cancelled: count("cancelled") }, ask, now, page, PAGE_SIZE);
  const [open, finished, deleted] = await Promise.all([
    ids.length > 0 ? db.task.findMany({ where: { tenantId, id: { in: ids } }, select: ROW }) : [], over(theirs, "done", done), over(theirs, "cancelled", cancelled),
  ]);
  const rows = new Map(open.map((t) => [t.id, t]));
  return {
    ...plan, tasks: [...ids.flatMap((id): TaskRow | TaskRow[] => rows.get(id) ?? []), ...finished, ...deleted],
    owners: owners.map((u) => ({ value: String(u.id), label: u.name })).sort((a, b) => a.label.localeCompare(b.label, "hu")),
  };
}

/** For the last column of the board while the view shows what is open. */
export const newestDone = async (tenantId: number, owner: string): Promise<TaskRow[]> => over({ ...(await scope(tenantId)), assignedToId: ownerId(owner) }, "done", { skip: 0, take: BOARD_DONE });

/** One task with its parts and what it belongs to. */
export const loadTask = (tenantId: number, id: number) => db.task.findFirst({
  where: { id, tenantId },
  select: { ...ROW, actualMinutes: true, parentTask: { select: { id: true, title: true } }, lead: { select: { id: true, subject: true } }, work: { select: { id: true, title: true } }, subTasks: { select: ROW, orderBy: { createdAt: "asc" } } },
});
