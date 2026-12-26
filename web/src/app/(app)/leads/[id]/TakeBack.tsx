"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteDraftOfferAction, takeBackOfferAction } from "@/app/actions/offers";
import { useCan } from "@/components/access/Access";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { TakenBack } from "@/lib/offers/sending";
import { useBusy } from "@/lib/use-busy";
import s from "@/components/customer/papers.module.css";

/** A refused offer, a wrong tap on "I sent it", or a draft nobody needs. The sale itself stays open. */
export function TakeBack({ id, number, draft }: { id: number; number: string; draft: boolean }) {
  const router = useRouter();
  const canDelete = useCan("records.delete");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  if (draft && !canDelete) return null;

  const run = (work: () => Promise<{ success: true } | { error: string }>) => {
    setError(null);
    start(async () => {
      try {
        const res = await work();
        if ("error" in res) { setError(res.error); return; }
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  };
  const back = (how: TakenBack) => run(() => takeBackOfferAction(id, how));

  return (
    <>
      {error && <p className={s.error} role="alert">{error}</p>}
      {draft ? <button type="button" className="btn-text" disabled={pending} aria-label={`Delete the draft ${number}`} onClick={() => confirm(`Delete the draft ${number}?`) && run(() => deleteDraftOfferAction(id))}>Delete</button> : (
        <DropdownMenu>
          <DropdownMenuTrigger className="btn-text" disabled={pending} aria-label={`Take back ${number}`}>Take back</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-48">
            <DropdownMenuItem onClick={() => back("refused")}>They refused it</DropdownMenuItem>
            <DropdownMenuItem onClick={() => back("not_sent")}>It never went out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
