import { db } from "@/lib/db";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { Seg } from "@/components/frame/Seg";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import k from "@/components/astryx/page.module.css";
import { MoreFilters } from "@/components/MoreFilters";
import { TasksClient } from "./TasksClient";
import { TasksKanban } from "./TasksKanban";
import { NewTaskButton } from "./NewTaskButton";
import { ViewToggle } from "./ViewToggle";
import { serializeTaskCost } from "@/lib/tasks/costing";
import { currentTenantId } from "@/lib/access/current";

interface SearchParams {
  status?: string;
  due?: string;
  view?: string;
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const view = params.view === "kanban" ? "kanban" : "list";
  const statusFilter = params.status ?? "open";
  const dueFilter = params.due ?? "all";

  const now = new Date();
  const todayStart = new Date(now.toDateString());
  const weekEnd = new Date(todayStart);
  weekEnd.setDate(weekEnd.getDate() + 7);

  const dueWhere =
    dueFilter === "overdue"
      ? { dueDate: { lt: todayStart } }
      : dueFilter === "today"
        ? { dueDate: { gte: todayStart, lt: new Date(todayStart.getTime() + 86400000) } }
        : dueFilter === "week"
          ? { dueDate: { gte: todayStart, lt: weekEnd } }
          : {};

  const statusWhere =
    view === "kanban"
      ? {} // kanban shows all statuses
      : statusFilter === "open"
        ? { status: { in: ["created", "not_started", "in_progress"] } }
        : statusFilter === "done"
          ? { status: "done" }
          : {};

  // The call of a reply that waits for a check is not owed yet.
  const calls = { AND: [notHeldContact(await doNotCallIds(tenantId))] };
  const tasks = await db.task.findMany({
    where: {
      tenantId,
      parentTaskId: null, ...calls,
      ...statusWhere,
      ...(view === "list" ? dueWhere : {}),
    },
    include: {
      company: { select: { id: true, name: true } },
      person:  { select: { id: true, firstName: true, lastName: true } },
      _count:  { select: { subTasks: true } },
    },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    take: view === "kanban" ? 500 : 200,
  });
  const tasksForClient = tasks.map(serializeTaskCost);

  const openCount = await db.task.count({
    where: {
      tenantId,
      status: { in: ["created", "not_started", "in_progress"] },
      parentTaskId: null, ...calls,
    },
  });

  const overdueCount = await db.task.count({
    where: {
      tenantId,
      status: { in: ["created", "not_started", "in_progress"] },
      dueDate: { lt: todayStart },
      parentTaskId: null, ...calls,
    },
  });

  const statusSeg = [
    { key: "open", label: "Open" },
    { key: "done", label: "Done" },
    { key: "all", label: "All" },
  ].map(({ key, label }) => ({ key, label, href: `/tasks?status=${key}&due=${dueFilter}&view=list` }));
  const dueSeg = [
    { key: "all", label: "All" },
    { key: "overdue", label: "Late" },
    { key: "today", label: "Today" },
    { key: "week", label: "This week" },
  ].map(({ key, label }) => ({ key, label, href: `/tasks?status=${statusFilter}&due=${key}&view=list` }));

  return (
    <>
      <PageHeader at="/tasks" facts={<span>{openCount} open{overdueCount > 0 && <>, <strong style={{ color: "var(--ui-danger-text)" }}>{overdueCount} late</strong></>}</span>} main={<NewTaskButton />} />
      <Sheet pad>
      <div className={k.tools}>
            {view === "list" && <Seg label="Due" current={dueFilter} items={dueSeg} />}
            <MoreFilters active={statusFilter === "open" ? 0 : 1}>
              {view === "list" && <Seg label="Status" current={statusFilter} items={statusSeg} />}
              <ViewToggle view={view} statusFilter={statusFilter} dueFilter={dueFilter} />
            </MoreFilters>
      </div>

      {view === "list" && <TasksClient tasks={tasksForClient} />}

      {view === "kanban" && <TasksKanban tasks={tasksForClient} />}
      </Sheet>
    </>
  );
}
