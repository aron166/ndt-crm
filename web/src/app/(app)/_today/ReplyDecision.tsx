"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@astryxdesign/core/Toast";
import { confirmReply, dismissReply } from "@/app/actions/reply-check";
import s from "./today.module.css";

/** The two answers to "is this reply a lead?". All copy is PROPOSAL. */
export function ReplyDecision({ leadId, name, saidNo = false }: { leadId: number; name: string; saidNo?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const decide = (write: typeof confirmReply, done: string) => start(async () => {
    setError(null);
    try {
      const res = await write(leadId);
      if ("error" in res) setError(res.error);
      else toast({ body: done, autoHideDuration: 5000 });
      router.refresh();
    } catch {
      setError("Nem sikerült menteni. Próbáld újra.");
    }
  });

  return (
    <div className={s.results}>
      <button type="button" className={s.result} disabled={pending} aria-label={`Igen, lead: ${name}`}
        onClick={() => decide(confirmReply, saidNo ? "A lead nyitva marad, a feladatai és a találkozói nem változtak." : "Bekerült a hívandó leadek közé.")}>Igen, lead</button>
      <button type="button" className={s.result} disabled={pending} aria-label={`Nem lead: ${name}`}
        onClick={() => decide(dismissReply, "Lezárva. A lezárt leadek között megtalálod.")}>Nem lead</button>
      {error && <p className={s.resultError} role="alert">{error}</p>}
    </div>
  );
}
