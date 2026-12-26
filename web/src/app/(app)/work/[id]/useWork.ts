"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { workStepAction, type WorkStep } from "@/app/actions/work";
import { visitLabel } from "@/lib/leads/next-move";
import { useBusy } from "@/lib/use-busy";
import { visitIsDue, type WorkFacts, type WorkMove } from "@/lib/work/work";
import type { Asks } from "./StepForm";

/** These ask one thing first; every other step is one tap. */
const ASKS: Partial<Record<WorkMove["key"], Asks>> = { start: "start", invoice: "invoice", cancel: "cancel", date: "date" };

/** What is open on the page of a job, and what each of its buttons does. */
export function useWork(workId: number, facts: WorkFacts) {
  const router = useRouter();
  const [asking, setAsking] = useState<Asks | null>(null);
  const [booking, setBooking] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useBusy();

  function step(what: WorkStep) {
    setError(null);
    run(async () => {
      try {
        const res = await workStepAction(workId, what);
        if ("error" in res) { setError(res.error); return; }
        if (what.do === "note") setNote(""); else setAsking(null);
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  }

  function go(m: Pick<WorkMove, "key">) {
    setError(null);
    if (ASKS[m.key]) return setAsking(ASKS[m.key]!);
    if (m.key === "book") return setBooking(true);
    if (m.key === "sign") return router.push(`/work/${workId}/signoff`);
    // A visit that is still ahead cannot have been held: most likely the wrong button.
    if (m.key === "done" && facts.visitAt && !visitIsDue(facts.visitAt, new Date()) && !confirm(`The booked time is still ahead (${visitLabel({ id: 0, at: facts.visitAt.getTime() })}). Mark it as done and cancel that time?`)) return;
    if (m.key === "done" || m.key === "paid" || m.key === "undo") step({ do: m.key });
  }

  return { asking, booking, setBooking, note, setNote, error, pending, step, go, back: () => { setError(null); setAsking(null); } };
}
