"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteDraftOfferAction, takeBackOfferAction } from "@/app/actions/offers";
import { useCan } from "@/components/access/Access";
import { Button } from "@/components/ui/button";
import type { TakenBack } from "@/lib/offers/sending";
import { useBusy } from "@/lib/use-busy";
import s from "./v2/lead2.module.css";

/** A refused offer, a wrong tap on "I sent it", or a draft nobody needs. The sale itself stays open. */
export function TakeBack({ id, number, draft }: { id: number; number: string; draft: boolean }) {
  const router = useRouter();
  const canDelete = useCan("records.delete");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  if (draft && !canDelete) return null;

  const run = (work: () => Promise<{ success: true } | { error: string }>) => {
    setError(null);
    start(async () => {
      try {
        const res = await work();
        if ("error" in res) { setError(res.error); return; }
        setAsking(false);
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  };
  const back = (how: TakenBack) => run(() => takeBackOfferAction(id, how));

  return (
    <>
      {draft ? <button type="button" className={s.linkBtn} disabled={pending} aria-label={`Delete the draft ${number}`} onClick={() => confirm(`Delete the draft ${number}?`) && run(() => deleteDraftOfferAction(id))}>Delete</button>
        : <button type="button" className={s.linkBtn} aria-expanded={asking} aria-label={`Take back ${number}`} onClick={() => setAsking(!asking)}>Take back</button>}
      {asking && (
        <div className={s.takeBack} role="group" aria-label="Why it is taken back">
          <Button type="button" variant="outline" disabled={pending} onClick={() => back("refused")}>They refused it</Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => back("not_sent")}>It never went out</Button>
        </div>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
    </>
  );
}
