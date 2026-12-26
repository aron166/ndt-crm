import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { OPEN } from "./labels";
import { planTasks, type TaskAsk } from "./plan";
import type { TaskRow } from "./task-row";

export const PAGE_SIZE = 100;
/** Of what is over the board shows only the newest. */
const BOARD_OVER = 50;

const ROW = {
  id: true, title: true, type: true, category: true, status: true, dueDate: true, startsAt: true, completedAt: true, bookingKind: true, estimatedMinutes: true, description: true,
  companyId: true, personId: true, leadId: true, parentTaskId: true,
  company: { select: { id: true, name: true } }, person: { select: { id: true, firstName: true, lastName: true } }, assignedTo: { select: { id: true, name: true } }, _count: { select: { subTasks: true } },
} satisfies Prisma.TaskSelect;

/** Everybody's own tasks, no subtasks. The call of a reply that waits for a check is not owed yet (the same rule counts the late ones in lib/late). */
const scope = async (tenantId: number): Promise<Prisma.TaskWhereInput> => ({ tenantId, parentTaskId: null, AND: [notHeldContact(await doNotCallIds(tenantId))] });

/** One page of the list with every count that stands around it. All of them are read from the same rows, so they agree. */
export async function loadTasks(tenantId: number, ask: TaskAsk, page: number, now: Date) {
  const marks = await db.task.findMany({ where: await scope(tenantId), select: { id: true, dueDate: true, status: true, completedAt: true, assignedTo: { select: { id: true, name: true } } } });
  const { ids, ...plan } = planTasks(marks.map(({ assignedTo: owner, ...t }) => ({ ...t, owner })), ask, now);
  const at = Math.min(page, Math.max(1, Math.ceil(ids.length / PAGE_SIZE))), here = ids.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE);
  const rows = new Map((await db.task.findMany({ where: { tenantId, id: { in: here } }, select: ROW })).map((t) => [t.id, t]));
  return { ...plan, total: ids.length, page: at, tasks: here.flatMap((id): TaskRow[] => { const row = rows.get(id); return row ? [row] : []; }) };
}

/** The cards of the board: all that is open, and the newest of what is over. */
export async function loadBoard(tenantId: number, owner = ""): Promise<TaskRow[]> {
  const where = { ...(await scope(tenantId)), ...(owner ? { assignedToId: Number(owner) || null } : {}) };
  const over = (status: string) => db.task.findMany({ where: { ...where, status }, select: ROW, orderBy: { updatedAt: "desc" }, take: BOARD_OVER });
  const [open, done, cancelled] = await Promise.all([db.task.findMany({ where: { ...where, status: { in: OPEN } }, select: ROW, orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }] }), over("done"), over("cancelled")]);
  return [...open, ...done, ...cancelled];
}

/** One task with its parts and what it belongs to. */
export const loadTask = (tenantId: number, id: number) => db.task.findFirst({
  where: { id, tenantId },
  select: { ...ROW, actualMinutes: true, parentTask: { select: { id: true, title: true } }, lead: { select: { id: true, subject: true } }, work: { select: { id: true, title: true } }, subTasks: { select: ROW, orderBy: { createdAt: "asc" } } },
});
