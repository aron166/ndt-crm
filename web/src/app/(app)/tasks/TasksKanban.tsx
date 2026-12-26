"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { moveTask } from "@/app/actions/tasks";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { useBusy } from "@/lib/use-busy";
import { TaskCard } from "./TaskCard";
import { TaskModal } from "./TaskModal";
import { completable, type TaskRow } from "./task-row";
import s from "./task-board.module.css";

const COLUMNS = [
  { key: "created", label: "To do", kind: "new" },
  { key: "in_progress", label: "In progress", kind: "working" },
  { key: "done", label: "Done", kind: "accepted" },
  { key: "cancelled", label: "Deleted", kind: "lost" },
] as const;
export type Column = (typeof COLUMNS)[number]["key"];

const columnOf = (t: TaskRow) => (t.status === "not_started" ? "created" : t.status);
/** "3h 20m", or nothing. */
const hours = (min: number) => [min >= 60 && `${Math.floor(min / 60)}h`, min % 60 > 0 && `${min % 60}m`].filter(Boolean).join(" ");

/** The same tasks as columns: drag one to move it. */
export function TasksKanban({ tasks: fromServer, totals, deleted, now }: {
  tasks: TaskRow[]; /** How many each column has over all pages. */ totals: Record<Column, number>; /** Only with everything: a task is deleted from its own page. */ deleted: boolean; now: Date;
}) {
  const router = useRouter();
  const [tasks, setTasks] = useState(fromServer);
  const [sent, setSent] = useState(fromServer);
  if (sent !== fromServer) { setSent(fromServer); setTasks(fromServer); } // fresh ones: a move, a new task, a filter
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<Column | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, run] = useBusy();
  const { promptLog, logModal } = useTaskCompletion();

  const put = (id: number, status: string) => setTasks((was) => was.map((t) => (t.id === id ? { ...t, status } : t)));
  function drop(to: Column) {
    const task = tasks.find((t) => t.id === dragging);
    setDragging(null); setOver(null);
    if (!task || columnOf(task) === to) return;
    put(task.id, to);
    setError(null);
    run(async () => {
      const res = await moveTask(task.id, to);
      if (res && "error" in res) { put(task.id, task.status); setError(res.error ?? null); return; }
      router.refresh();
      // A call or a mail that was just done can be written down on the customer.
      if (to === "done") promptLog(completable(task));
    });
  }

  return (
    <>
      <TaskModal open={adding} onClose={() => { setAdding(false); router.refresh(); }} />
      {logModal}
      {error && <p role="alert" className={s.error}>{error}</p>}
      <div className={s.board}>
        {COLUMNS.filter((c) => deleted || c.key !== "cancelled").map((c) => {
          const at = (all: TaskRow[]) => all.filter((t) => columnOf(t) === c.key), cards = at(tasks), total = totals[c.key] + cards.length - at(fromServer).length;
          // The planned time only of a column that is here as a whole.
          const time = cards.length === total && hours(cards.reduce((n, t) => n + (t.estimatedMinutes ?? 0), 0));
          return (
            <section key={c.key} className={s.col} aria-label={c.label} data-hover={over === c.key || undefined}
              onDragOver={(e) => { e.preventDefault(); setOver(c.key); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={() => drop(c.key)}>
              <header className={s.colHead} data-kind={c.kind}>
                <h2>{c.label}</h2><span>{total.toLocaleString("en-GB")}</span>{time && <span className={s.time}>{time}</span>}
                {/* A new task is always one to do. */}
                {c.key === "created" && <button type="button" className={`btn sm icon ghost ${s.add}`} aria-label="Add task" title="Add task" onClick={() => setAdding(true)}><Plus aria-hidden /></button>}
              </header>
              <div className={s.cards}>
                {cards.map((t) => <TaskCard key={t.id} task={t} now={now} dragging={dragging === t.id} onDragStart={() => setDragging(t.id)} onDragEnd={() => { setDragging(null); setOver(null); }} />)}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
