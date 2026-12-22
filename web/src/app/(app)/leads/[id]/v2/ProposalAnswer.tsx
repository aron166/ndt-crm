"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@astryxdesign/core/Toast";
import { answerLeadProposal } from "@/app/actions/lead-proposal";
import s from "../../../_today/today.module.css";

/** An integration read a "no": a person closes the lead, or keeps it. All copy is PROPOSAL. */
export function ProposalAnswer({ id, name }: { id: number; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const answer = (close: boolean) => start(async () => {
    setError(null);
    try {
      const res = await answerLeadProposal(id, close);
      if ("error" in res) setError(res.error);
      else toast({ body: close ? "Lezárva: Elveszett." : "Nyitva marad.", autoHideDuration: 5000 });
      router.refresh();
    } catch {
      setError("Nem sikerült menteni. Próbáld újra.");
    }
  });

  return (
    <div className={s.results}>
      <button type="button" className={s.result} disabled={pending} aria-label={`Lezárom: ${name}`} onClick={() => answer(true)}>Lezárom</button>
      <button type="button" className={s.result} disabled={pending} aria-label={`Nyitva marad: ${name}`} onClick={() => answer(false)}>Nyitva marad</button>
      {error && <p className={s.resultError} role="alert">{error}</p>}
    </div>
  );
}
