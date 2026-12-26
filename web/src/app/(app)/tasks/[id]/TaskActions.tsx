"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, RotateCcw } from "lucide-react";
import { reopenTask } from "@/app/actions/tasks";
import { HeaderSave } from "@/components/frame/HeaderSave";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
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
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));
  const { complete, logModal } = useTaskCompletion();
  const save = (work: () => Promise<{ error?: string } | void>) => { setError(null); run(async () => { const res = await work(); if (res?.error) setError(res.error); }); };
  const reopen = async () => { const res = await reopenTask(task.id); if (!res?.error) router.refresh(); return res; };
  return (
    <HeaderSave error={error}>
      {task.status === "done"
        ? <button type="button" className="btn primary" disabled={busy} onClick={() => save(reopen)}><RotateCcw aria-hidden />Reopen</button>
        : <button type="button" className="btn primary" disabled={busy} onClick={() => save(() => complete(completable(task)))}><Check aria-hidden />Done</button>}
      {logModal}
    </HeaderSave>
  );
}
