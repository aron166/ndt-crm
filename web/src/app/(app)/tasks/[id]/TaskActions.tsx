"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, RotateCcw } from "lucide-react";
import { reopenTask } from "@/app/actions/tasks";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { useBusy } from "@/lib/use-busy";
import { TaskModal } from "../TaskModal";
import { completable, editable, type TaskRow } from "../task-row";

/** Edit, beside the one main button of the page. */
export function EditTask({ task }: { task: TaskRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}><Pencil aria-hidden /><span>Edit</span></button>
      <TaskModal open={open} onClose={() => { setOpen(false); router.refresh(); }} initial={editable(task)} />
    </>
  );
}

/** Done, or Reopen once it is done. */
export function FinishTask({ task }: { task: TaskRow }) {
  const router = useRouter();
  const [busy, run] = useBusy();
  const { complete, logModal } = useTaskCompletion();
  if (task.status === "done") return <button type="button" className="btn primary" disabled={busy} onClick={() => run(async () => { await reopenTask(task.id); router.refresh(); })}><RotateCcw aria-hidden />Reopen</button>;
  return <><button type="button" className="btn primary" disabled={busy} onClick={() => run(async () => { await complete(completable(task)); })}><Check aria-hidden />Done</button>{logModal}</>;
}
