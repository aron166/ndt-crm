import { db } from "@/lib/db";
import { familyFirst } from "@/lib/names";
import { notFound } from "next/navigation";
import Link from "next/link";
import { formatDate, formatDateTime } from "@/lib/utils";
import { TaskStatusBadge } from "@/components/TaskStatusBadge";
import { TaskDetailClient } from "./TaskDetailClient";
import { serializeTaskCost } from "@/lib/tasks/costing";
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
              <Link href={`/persons/${task.person.id}`} className={k.link}>{familyFirst(task.person) ?? "-"}</Link>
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
