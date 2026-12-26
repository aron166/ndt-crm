"use client";

import { useEffect, useState } from "react";
import { getLeadStagePrompt } from "@/app/actions/leads";
import { useBusy } from "@/lib/use-busy";

type Prompt = NonNullable<Awaited<ReturnType<typeof getLeadStagePrompt>>>;

/** The opportunity a finished task was about. Closes when there is nothing to ask; `failed` when it did not load, `again` asks once more. */
export function useStagePrompt(taskId: number, onClose: () => void) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [failed, setFailed] = useState(false), [round, setRound] = useState(0);
  const [loading, run] = useBusy(() => setFailed(true));
  useEffect(() => {
    let alive = true;
    run(async () => {
      const p = await getLeadStagePrompt(taskId);
      if (!alive) return;
      // A closed or missing opportunity has nothing to ask about.
      if (p === null) onClose(); else setPrompt(p);
    });
    return () => { alive = false; };
  }, [taskId, onClose, run, round]);
  return { prompt, failed, loading, again: () => setRound((r) => r + 1) };
}
