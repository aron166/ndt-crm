"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { deleteTask, reopenTask } from "@/app/actions/tasks";
import { SectionHead } from "@/components/frame/SectionHead";
import { Table, type Col } from "@/components/frame/Table";
import { QuietLink } from "@/components/QuietLink";
import { useRowSave } from "@/components/useRowSave";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { whenOfTask } from "@/lib/due";
import { shortDate } from "@/lib/short-date";
import { familyFirst } from "@/lib/utils";
import { buckets, bucketOf, whenDue } from "./days";
import { isOver, TYPE_LABEL } from "./labels";
import { groupOf } from "./plan";
import { TaskModal } from "./TaskModal";
import { completable, editable, wordsOf, type TaskRow } from "./task-row";
import { Tick } from "./Tick";
import s from "./tasks.module.css";

/** The tasks day by day. The circle finishes one; edit and delete show on the row that is meant. */
export function TaskGroups({ tasks, now: at, totals, empty }: {
  tasks: TaskRow[]; now?: Date; /** How many each group has over all pages. */ totals?: Record<string, number>;
  /** In place of the groups when there are none: the edit window is part of this list, so the list itself stays on the page. */ empty?: ReactNode;
}) {
  const router = useRouter();
  const [now] = useState(() => at ?? new Date());
  const [edit, setEdit] = useState<TaskRow | null>(null);
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const { save, said } = useRowSave();
  const { complete } = useTaskCompletion();

  const mark = (id: number, on: boolean) => setTicked((was) => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next; });
  const refreshAfter = (id: number, work: () => Promise<{ error?: string } | void>) => save(id, async () => { const res = await work(); if (!res?.error) router.refresh(); return res; });
  const finish = (t: TaskRow) => { mark(t.id, true); save(t.id, () => complete(completable(t)), () => mark(t.id, false)); };
  const reopen = (t: TaskRow) => { mark(t.id, false); refreshAfter(t.id, () => reopenTask(t.id)); };
  const remove = (t: TaskRow) => { if (confirm("Delete this task?")) refreshAfter(t.id, () => deleteTask(t.id)); };

  const people = (t: TaskRow) => [t.company?.name, familyFirst(t.person)].filter(Boolean).join(", ");
  function when(t: TaskRow) {
    if (isOver(t.status)) return t.completedAt ? shortDate(t.completedAt, now) : null;
    const due = whenDue(t, now);
    if (!due) return null;
    if (due.late) return <span className={s.late}>{due.text}</span>;
    // The group says the day: the row says only the hour.
    return bucketOf(t, now) === "later" ? shortDate(whenOfTask(t).at!, now) : due.text.match(/\d\d:\d\d/)?.[0];
  }

  const cols: Col<TaskRow>[] = [
    { key: "who", label: "Customer", width: 320, cell: (t) => (
      <>
        {t.company && <QuietLink href={`/companies/${t.company.id}`}>{t.company.name}</QuietLink>}
        {t.person && <span className={t.company ? s.quiet : undefined}>{t.company && ", "}<QuietLink href={`/persons/${t.person.id}`}>{familyFirst(t.person) ?? "No name"}</QuietLink></span>}
      </>
    ) },
    { key: "type", label: "Type", width: 96, drop: 2, cell: (t) => <span className={s.quiet}>{TYPE_LABEL[t.type ?? ""] ?? t.type}</span> },
    { key: "owner", label: "Owner", width: 108, drop: 3, cell: (t) => <span className={s.quiet}>{t.assignedTo?.name}</span> },
    { key: "do", label: "Edit and delete", width: 84, bare: true, hover: true, cell: (t) => (
      <span className={s.do}>
        <button type="button" className="btn sm icon ghost" aria-label="Edit" title="Edit" onClick={() => { setEdit(t); setOpen(true); }}><Pencil aria-hidden /></button>
        <button type="button" className="btn sm icon ghost" aria-label="Delete" title="Delete" onClick={() => remove(t)}><Trash2 aria-hidden /></button>
      </span>
    ) },
    { key: "when", label: "When", width: 116, num: true, phone: "value", cell: when },
  ];
  const about = (t: TaskRow) => [t.status === "in_progress" && "in progress", t._count.subTasks > 0 && `${t._count.subTasks} ${t._count.subTasks === 1 ? "subtask" : "subtasks"}`].filter(Boolean).join(", ") || null;

  const inGroup = (key: string) => tasks.filter((t) => groupOf(t, now) === key);
  const groups = [
    ...buckets(now).map((b) => ({ key: b.key, title: b.long, rows: inGroup(b.key) })),
    { key: "done", title: "Done", rows: inGroup("done") }, { key: "cancelled", title: "Deleted", rows: inGroup("cancelled") },
  ].filter((g) => g.rows.length > 0);

  return (
    <>
      <TaskModal open={open} onClose={() => { setOpen(false); setEdit(null); router.refresh(); }} initial={edit ? editable(edit) : undefined} />
      {groups.length === 0 ? empty : <div className={s.groups}>
        {groups.map((g) => (
          <section key={g.key} aria-labelledby={`g-${g.key}`} className={s.group} data-late={g.key === "late" || undefined}>
            <SectionHead id={`g-${g.key}`} title={g.title} count={totals?.[g.key] ?? g.rows.length} />
            <Table
              label={g.title} nameLabel="Task" head={false} rows={g.rows} cols={cols} rowKey={(t) => t.id} name={wordsOf} about={about} href={(t) => `/tasks/${t.id}`} phone={(t) => people(t) || about(t) || TYPE_LABEL[t.type ?? ""] || ""}
              lead={(t) => { const over = isOver(t.status); return <Tick done={over || ticked.has(t.id)} disabled={!over && ticked.has(t.id)} title={wordsOf(t)} onClick={() => (over ? reopen(t) : finish(t))} />; }}
              under={(t) => said(t.id)}
            />
          </section>
        ))}
      </div>}
    </>
  );
}
