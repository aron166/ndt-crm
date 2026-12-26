"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine } from "lucide-react";
import { reopenTask } from "@/app/actions/tasks";
import { isOver } from "@/app/(app)/tasks/labels";
import { TaskModal } from "@/app/(app)/tasks/TaskModal";
import { Tick } from "@/app/(app)/tasks/Tick";
import t from "@/components/customer/sale-table.module.css";
import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import { Due } from "@/components/next-step/Due";
import { useRowSave } from "@/components/useRowSave";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { en } from "@/lib/en";
import { shortDate } from "@/lib/short-date";

interface Task {
  id: number; title: string; type: string | null; status: string; dueDate: string | Date | null; estimatedMinutes: number | null; description: string | null; category: string | null;
  companyId: number | null; personId: number | null; leadId: number | null; parentTaskId: number | null;
  _count: { subTasks: number };
}

/** The tasks of a company or a person, the open ones first; ticked off, opened again and changed right here. */
export function ContextTasksTab({ tasks, companyId, companyName, personId, personName }: { tasks: Task[]; companyId?: number; companyName?: string; personId?: number; personName?: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [all, setAll] = useState(false);
  const [now] = useState(() => new Date());
  const { busy, save, said } = useRowSave();
  const { complete, logModal } = useTaskCompletion();
  const open = tasks.filter((x) => !isOver(x.status)), done = tasks.filter((x) => isOver(x.status)), rows = all ? [...open, ...done] : open;
  const change = editing === "new" ? null : editing;

  const flip = (x: Task) => save(x.id, async () => {
    if (isOver(x.status)) { const res = await reopenTask(x.id); if (!res?.error) router.refresh(); return res; }
    return complete({ id: x.id, title: x.title, type: x.type, companyId: x.companyId ?? companyId ?? null, personId: x.personId ?? personId ?? null, leadId: x.leadId, companyName, personName });
  });
  const cols: Col<Task>[] = [
    { key: "edit", label: "Edit", width: 54, bare: true, hover: true, phone: "act", cell: (x) => <button type="button" className="btn ghost icon sm" aria-label="Edit" title={`Edit: ${en(x.title)}`} onClick={() => setEditing(x)}><PencilLine aria-hidden /></button> },
    { key: "due", label: "Due", width: 132, num: true, cell: (x) => x.dueDate && (isOver(x.status) ? <span className={t.muted}>{shortDate(new Date(x.dueDate), now)}</span> : <Due at={new Date(x.dueDate)} now={now} />) },
  ];

  return (
    <Section title="Tasks" count={rows.length || null} action={<button type="button" className="btn-text" onClick={() => setEditing("new")}>Add</button>}>
      <TaskModal
        open={editing !== null} onClose={() => { setEditing(null); router.refresh(); }}
        initial={change ? {
          id: change.id, title: change.title, type: change.type, status: change.status, dueDate: change.dueDate instanceof Date ? change.dueDate.toISOString() : change.dueDate ?? undefined,
          estimatedMinutes: change.estimatedMinutes, description: change.description, companyId: change.companyId, companyName, personId: change.personId, personName,
        } : { companyId: companyId ?? null, companyName, personId: personId ?? null, personName }}
      />
      {logModal}
      {tasks.length > 0 && (
        <div className={t.table}>
          {rows.length > 0 && <Table label="Tasks" nameLabel="Task" head={false} rows={rows} cols={cols} rowKey={(x) => x.id} name={(x) => en(x.title)} href={(x) => `/tasks/${x.id}`}
            about={(x) => [x.status === "in_progress" ? "in progress" : x.status === "cancelled" && "deleted", x._count.subTasks > 0 && `${x._count.subTasks} subtasks`].filter(Boolean).join(", ") || null}
            phone={(x) => x.dueDate && <Due at={new Date(x.dueDate)} now={now} />}
            lead={(x) => <Tick done={isOver(x.status)} disabled={busy} title={en(x.title)} onClick={() => flip(x)} />}
            under={(x) => said(x.id)} />}
          {done.length > 0 && <button type="button" className="btn-text" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide" : "Show"} {done.length} finished</button>}
        </div>
      )}
    </Section>
  );
}
