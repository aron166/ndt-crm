"use client";

import { startTransition, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { completeTask } from "@/app/actions/tasks";
import { loadAfterDone, useAfterDone } from "./AfterDone";

export interface CompletableTask {
  id: number;
  title: string;
  type: string | null;
  companyId: number | null;
  personId: number | null;
  /** Set when the task serves a lead (e.g. a callback): drives the stage question. */
  leadId?: number | null;
  companyName?: string;
  personName?: string;
}

/**
 * Finishing a task, and the questions after it (the call result, the log, the stage). Which ones, and in what order, is one rule:
 * `completionPromptsFor` in lib/interactions.ts. Their window is not part of the page that ticks: AfterDone in the shell shows it.
 *
 * `complete` resolves once the task is marked done; the questions can be left, the task stays done. `then` runs after the last of them.
 * `ask` asks them for a task that was finished another way (dragged to Done).
 */
export function useTaskCompletion() {
  const router = useRouter(), ask = useAfterDone();
  useEffect(loadAfterDone, []);

  const complete = useCallback(
    async (task: CompletableTask, then?: () => void) => {
      const res = await completeTask(task.id);
      // A denied action wrote nothing, so there is nothing to ask about.
      // Without this the stage dialog opened over an untouched task and its
      // "Move" would have been the only thing that took effect.
      if (res && "error" in res) return res;
      // The refresh is a full RSC round trip. Outside a transition it blocked the
      // click that ticked the task off, and delayed the follow-up window behind it.
      // The task IS done before the window opens either way - only the re-render moves.
      startTransition(() => router.refresh());
      ask(task, then);
    },
    [router, ask],
  );

  return { complete, ask };
}
