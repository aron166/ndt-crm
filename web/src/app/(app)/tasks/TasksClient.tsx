"use client";

import { TYPE_LABEL } from "./labels";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TaskModal } from "./TaskModal";
import { TaskStatusBadge } from "@/components/TaskStatusBadge";
import { reopenTask, deleteTask } from "@/app/actions/tasks";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { CheckCircle2, RotateCcw, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { Badge } from "@astryxdesign/core/Badge";
import k from "@/components/astryx/page.module.css";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

interface Task {
  id: number;
  title: string;
  type: string | null;
  category: string | null;
  status: string;
  dueDate: Date | null;
  estimatedMinutes: number | null;
  description: string | null;
  companyId: number | null;
  personId: number | null;
  leadId: number | null;
  parentTaskId: number | null;
  company: { id: number; name: string } | null;
  person: { id: number; firstName: string | null; lastName: string | null } | null;
  costCode: string | null;
  costQuantity: number | null;
  costUnit: string | null;
  costUnitRate: number | null;
  _count: { subTasks: number };
}

interface TasksClientProps {
  tasks: Task[];
}

// Calendar-like: "nov. 17." fits the when-column; the year only matters past this year, and the group says late or later.
const shortDay = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", month: "short", day: "numeric" });
const budapestFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" });
function budapestDayKey(d: Date): string {
  return budapestFmt.format(d);
}

type GroupKey = "overdue" | "today" | "tomorrow" | "later" | "none" | "done";

// PROPOSAL copy (Holnap, Később, Nincs határidő, Kész group labels; ma, holnap relative days)
const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "overdue", label: "Late" },
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "later", label: "Later" },
  { key: "none", label: "No due date" },
  { key: "done", label: "Done" },
];

function groupOf(t: Task): GroupKey {
  if (t.status === "done" || t.status === "cancelled") return "done";
  if (!t.dueDate) return "none";
  const now = Date.now();
  const key = budapestDayKey(new Date(t.dueDate));
  const todayKey = budapestDayKey(new Date(now));
  if (key < todayKey) return "overdue";
  if (key === todayKey) return "today";
  if (key === budapestDayKey(new Date(now + 86400000))) return "tomorrow";
  return "later";
}

// Date-only values are stored as UTC midnight
function dateOnly(d: Date) {
  const x = new Date(d);
  return x.getUTCHours() === 0 && x.getUTCMinutes() === 0;
}

const REL: Partial<Record<GroupKey, string>> = { overdue: "late", today: "today", tomorrow: "tomorrow" };

export function TasksClient({ tasks }: TasksClientProps) {
  const router = useRouter();
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const { complete, logModal } = useTaskCompletion();

  function handleComplete(task: Task) {
    const personName = task.person
      ? `${task.person.lastName ?? ""} ${task.person.firstName ?? ""}`.trim()
      : undefined;
    return complete({
      id: task.id,
      title: task.title,
      type: task.type,
      companyId: task.companyId,
      personId: task.personId,
      leadId: task.leadId,
      companyName: task.company?.name,
      personName,
    });
  }

  // Both were bare `await action(); router.refresh()` inside the click — the
  // await and the refresh's re-render ran as blocking work attributed to the
  // interaction. Same `startTransition` shape the kanbans already use.
  const [, startTransition] = useBusy();

  function handleReopen(id: number) {
    startTransition(async () => {
      await reopenTask(id);
      router.refresh();
    });
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this task?")) return;
    startTransition(async () => {
      await deleteTask(id);
      router.refresh();
    });
  }

  return (
    <>
      <TaskModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditTask(null);
          router.refresh();
        }}
        initial={
          editTask
            ? {
                id: editTask.id,
                title: editTask.title,
                type: editTask.type,
                category: editTask.category,
                status: editTask.status,
                dueDate: editTask.dueDate?.toISOString(),
                estimatedMinutes: editTask.estimatedMinutes,
                description: editTask.description,
                companyId: editTask.companyId ?? undefined,
                personId: editTask.personId ?? undefined,
                costCode: editTask.costCode,
                costQuantity: editTask.costQuantity,
                costUnit: editTask.costUnit,
                costUnitRate: editTask.costUnitRate,
              }
            : undefined
        }
      />
      {logModal}

      {tasks.length === 0 && (
        <div className={k.empty}>
          <span>No tasks in this view.</span>
        </div>
      )}
      {GROUPS.map((g) => {
        const rows = tasks.filter((t) => groupOf(t) === g.key);
        if (rows.length === 0) return null;
        return (
          <section key={g.key} className={k.group} aria-labelledby={`g-${g.key}`}>
            <div className={k.groupHead}>
              <h2 id={`g-${g.key}`} className={k.groupTitle}>{g.label}</h2>
              <span className={k.muted}>{rows.length}</span>
            </div>
            {rows.map((t) => {
              const done = t.status === "done" || t.status === "cancelled";
              const timed = g.key === "today" || g.key === "tomorrow";
              return (
                <div key={t.id} className={k.row} data-u={g.key === "overdue" || g.key === "today" || g.key === "done" ? g.key : undefined}>
                  <span className={k.bar} />
                  <div className={k.cell}>
                    <div className={k.nameLine}>
                      <Link href={`/tasks/${t.id}`} className={k.name}>{en(t.title)}</Link>
                      {t.type && <Badge variant="neutral" label={TYPE_LABEL[t.type] ?? t.type} />}
                    </div>
                  </div>
                  <div className={k.cell}>
                    <div className={k.meta}>
                      {t.company && <Link href={`/companies/${t.company.id}`} className={k.strong}>{t.company.name}</Link>}
                      {t.person && <Link href={`/persons/${t.person.id}`} className={k.muted}>{t.person.lastName} {t.person.firstName}</Link>}
                      {!t.company && !t.person && <span className={k.muted}>-</span>}
                    </div>
                    <div className={k.meta}>
                      <TaskStatusBadge status={t.status} />
                      {t._count.subTasks > 0 && <span className={k.muted}>↳ {t._count.subTasks}</span>}
                    </div>
                  </div>
                  <div className={k.cell}>
                    {t.dueDate ? (
                      <>
                        <span className={k.time}>
                          {timed && !dateOnly(t.dueDate)
                            ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(t.dueDate))
                            : shortDay.format(new Date(t.dueDate))}
                        </span>
                        {REL[g.key] && <span className={k.muted}>{REL[g.key]}</span>}
                      </>
                    ) : <span className={k.muted}>-</span>}
                  </div>
                  <div className={k.cellEnd}>
                    {!done && (
                      <button type="button" className={`${k.btn} ${g.key === "overdue" || g.key === "today" ? k.btnPrimary : ""}`} onClick={() => handleComplete(t)} title="Done">
                        <CheckCircle2 className="size-4" />
                        Done
                      </button>
                    )}
                    <button type="button" className={`${k.btn} ${k.btnIcon}`} aria-label="Edit" title="Edit"
                      onClick={() => { setEditTask(t); setModalOpen(true); }}>
                      <Pencil className="size-4" />
                    </button>
                    {done && (
                      <button type="button" className={`${k.btn} ${k.btnIcon}`} aria-label="Reopen" title="Reopen"
                        onClick={() => handleReopen(t.id)}>
                        <RotateCcw className="size-4" />
                      </button>
                    )}
                    <button type="button" className={`${k.btn} ${k.btnIcon}`} style={{ marginLeft: 8 }} aria-label="Delete" title="Delete"
                      onClick={() => handleDelete(t.id)}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      {tasks.length >= 200 && (
        <p className={k.muted}>Showing the first 200 tasks, narrow them with the filters.</p>
      )}
    </>
  );
}
