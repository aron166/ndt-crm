"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@astryxdesign/core/Toast";
import { answerLeadProposal } from "@/app/actions/lead-proposal";
import s from "../../../_today/today.module.css";
import { useBusy } from "@/lib/use-busy";

/** An integration read a "no": a person closes the lead, or keeps it.*/
export function ProposalAnswer({ id, name }: { id: number; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useBusy();
  const [error, setError] = useState<string | null>(null);

  const answer = (close: boolean) => start(async () => {
    setError(null);
    try {
      const res = await answerLeadProposal(id, close);
      if ("error" in res) setError(res.error);
      else toast({ body: close ? "Closed as lost." : "Kept open.", autoHideDuration: 5000 });
      router.refresh();
    } catch {
      setError("Could not save. Try again.");
    }
  });

  return (
    <div className={s.results}>
      <button type="button" className={s.result} disabled={pending} aria-label={`Close it: ${name}`} onClick={() => answer(true)}>Close it</button>
      <button type="button" className={s.result} disabled={pending} aria-label={`Keep it open: ${name}`} onClick={() => answer(false)}>Keep it open</button>
      {error && <p className={s.resultError} role="alert">{error}</p>}
    </div>
  );
}
