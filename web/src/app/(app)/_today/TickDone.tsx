"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { useToast } from "@astryxdesign/core/Toast";
import { useTaskCompletion, type CompletableTask } from "@/components/useTaskCompletion";
import { useBusy } from "@/lib/use-busy";

/** Marks a task as done, with the same questions after it as on the task list. */
export function TickDone({ task, className }: { task: CompletableTask; className?: string }) {
  const { complete, logModal } = useTaskCompletion();
  const toast = useToast();
  const [pending, start] = useBusy();
  const [done, setDone] = useState(false);
  const tick = () => start(async () => {
    try {
      const res = await complete(task);
      if (res && "error" in res) toast({ type: "error", body: res.error });
      else setDone(true);
    } catch {
      toast({ type: "error", body: "Could not save. Try again." });
    }
  });
  return (
    <>
      <button type="button" className={className} disabled={pending || done} onClick={tick} aria-label={`Done: ${task.title}`}><Check aria-hidden /><span>Done</span></button>
      {logModal}
    </>
  );
}
