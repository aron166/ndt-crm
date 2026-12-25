import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import Link from "next/link";
import { formatDate, formatDateTime, formatHUF } from "@/lib/utils";
import { TaskStatusBadge } from "@/components/TaskStatusBadge";
import { TaskDetailClient } from "./TaskDetailClient";
import { serializeTaskCost, rollupTaskCost, costCodeLabel } from "@/lib/tasks/costing";
import { EntityTags } from "@/components/tags/EntityTags";
import { AuditLogTab } from "@/components/AuditLogTab";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  const taskId = parseInt(id, 10);
  if (isNaN(taskId)) notFound();

  const task = await db.task.findFirst({
    where: { id: taskId, tenantId },
    include: {
      company: { select: { id: true, name: true } },
      person: { select: { id: true, firstName: true, lastName: true } },
      subTasks: {
        include: {
          company: { select: { id: true, name: true } },
          person: { select: { id: true, firstName: true, lastName: true } },
          _count: { select: { subTasks: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      parentTask: { select: { id: true, title: true } },
    },
  });

  if (!task) notFound();

  const taskForClient = {
    ...serializeTaskCost(task),
    subTasks: task.subTasks.map(serializeTaskCost),
  };
  const costRollup = rollupTaskCost(
    { costCode: taskForClient.costCode, costAmount: taskForClient.costAmount },
    taskForClient.subTasks.map((s) => ({ costCode: s.costCode, costAmount: s.costAmount })),
  );

  return (
    <div>
      <Link href="/tasks" className={k.back}>
        <ArrowLeft className="size-4" />
        Back to tasks
      </Link>

      <PageHeader
        title={en(task.title)}
        eyebrow={
          task.parentTask ? (
            <>
              Subtask of:{" "}
              <Link href={`/tasks/${task.parentTask.id}`} className={k.link}>
                {en(task.parentTask.title)}
              </Link>
            </>
          ) : undefined
        }
      />

      <div className={k.split}>
        <div>
          {task.description && (
            <section className={k.section}>
              <h2 className={k.h2}>Description</h2>
              <p style={{ margin: 0, whiteSpace: "pre-line", color: "var(--ui-text)" }}>{en(task.description)}</p>
            </section>
          )}

          {costRollup.byCode.length > 0 && (
            <section className={k.section}>
              <div className={k.kv}>
                <h2 className={k.h2}>Billing</h2>
                <span className={k.num}><strong>{formatHUF(costRollup.total)}</strong></span>
              </div>
              <div className={k.tableWrap}>
                <table className={k.table}>
                  <tbody>
                    {costRollup.byCode.map((line) => (
                      <tr key={line.code}>
                        <td>{costCodeLabel(line.code)}</td>
                        <td className={k.num} style={{ textAlign: "right" }}>{formatHUF(line.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <span className={k.muted}>
                This task and its subtasks summed by cost code · the invoice is made from this.
              </span>
            </section>
          )}

          <section className={k.section}>
            <TaskDetailClient task={taskForClient} />
          </section>

          <section className={k.section}>
            <h2 className={k.h2}>Tags</h2>
            <EntityTags type="task" id={task.id} />
          </section>

          <section className={k.section}>
            <details>
              <summary className={k.muted} style={{ cursor: "pointer" }}>History</summary>
              <div style={{ marginTop: 12 }}>
                <AuditLogTab type="task" id={task.id} />
              </div>
            </details>
          </section>
        </div>

        <aside className={`${k.card} ${k.asideFirst}`}>
          <div className={k.kv}><span>Status</span><TaskStatusBadge status={task.status} /></div>
          <div className={k.kv}><span>Type</span><span>{(task.type ?? "internal").replace("_", " ")}</span></div>
          <div className={k.kv}><span>Category</span><span>{task.category ?? "-"}</span></div>
          {task.dueDate && <div className={k.kv}><span>Due</span><span>{formatDate(task.dueDate)}</span></div>}
          {task.company && (
            <div className={k.kv}>
              <span>Company</span>
              <Link href={`/companies/${task.company.id}`} className={k.link}>{task.company.name}</Link>
            </div>
          )}
          {task.person && (
            <div className={k.kv}>
              <span>Person</span>
              <Link href={`/persons/${task.person.id}`} className={k.link}>{task.person.lastName} {task.person.firstName}</Link>
            </div>
          )}
          {task.estimatedMinutes && (
            <div className={k.kv}>
              <span>Planned</span>
              <span>
                {task.estimatedMinutes} min
                {task.actualMinutes && ` / actual: ${task.actualMinutes} min`}
              </span>
            </div>
          )}
          {task.completedAt && <div className={k.kv}><span>Completed</span><span>{formatDateTime(task.completedAt)}</span></div>}
        </aside>
      </div>
    </div>
  );
}
