"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { FormError } from "@/components/ui/FormError";
import { useTaskCompletion, type CompletableTask } from "@/components/useTaskCompletion";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** Marks a task as done, with the same questions after it as on the task list. */
export function TickDone({ task, className }: { task: CompletableTask; className?: string }) {
  const { complete, logModal } = useTaskCompletion();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));
  const [done, setDone] = useState(false);
  const tick = () => {
    setError(null);
    start(async () => {
      const res = await complete(task);
      if (res?.error) setError(res.error); else setDone(true);
    });
  };
  return (
    <>
      <button type="button" className={className} disabled={pending || done} onClick={tick} aria-label={`Done: ${task.title}`}><Check aria-hidden /><span>Done</span></button>
      <FormError>{error}</FormError>
      {logModal}
    </>
  );
}
