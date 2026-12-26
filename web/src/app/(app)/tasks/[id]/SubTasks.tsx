"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reopenTask } from "@/app/actions/tasks";
import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import { Due } from "@/components/next-step/Due";
import { useRowSave } from "@/components/useRowSave";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { shortDate } from "@/lib/short-date";
import { familyFirst } from "@/lib/utils";
import { isOver } from "../labels";
import { TaskModal } from "../TaskModal";
import { completable, wordsOf, type TaskRow } from "../task-row";
import { Tick } from "../Tick";

/** The parts of a task, ticked off one by one. */
export function SubTasks({ task, rows, now }: { task: TaskRow; rows: TaskRow[]; now: Date }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, save, said } = useRowSave();
  const { complete, logModal } = useTaskCompletion();
  const flip = (t: TaskRow) => save(t.id, async () => {
    if (!isOver(t.status)) return complete(completable(t));
    const res = await reopenTask(t.id);
    if (!res?.error) router.refresh();
    return res;
  });
  const cols: Col<TaskRow>[] = [{ key: "due", label: "Due", width: 132, phone: "value", cell: (t) => t.dueDate && (isOver(t.status) ? shortDate(t.dueDate, now) : <Due at={t.dueDate} now={now} />) }];
  return (
    <Section title="Subtasks" count={rows.length || null} action={<button type="button" className="btn-text" onClick={() => setOpen(true)}>Add</button>}>
      <TaskModal open={open} onClose={() => { setOpen(false); router.refresh(); }} initial={{ parentTaskId: task.id, companyId: task.companyId, companyName: task.company?.name, personId: task.personId, personName: familyFirst(task.person) }} />
      {logModal}
      {rows.length > 0 && <Table label="Subtasks" nameLabel="Task" head={false} rows={rows} cols={cols} rowKey={(t) => t.id} name={wordsOf} href={(t) => `/tasks/${t.id}`}
        about={(t) => (t.status === "in_progress" ? "in progress" : t.status === "cancelled" ? "deleted" : null)}
        lead={(t) => <Tick done={isOver(t.status)} disabled={busy} title={wordsOf(t)} onClick={() => flip(t)} />}
        under={(t) => said(t.id)} />}
    </Section>
  );
}
