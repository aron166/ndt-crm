"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@astryxdesign/core/Toast";
import { confirmReply, dismissReply } from "@/app/actions/reply-check";
import s from "@/components/customer/record.module.css";
import { useBusy } from "@/lib/use-busy";

/** The two answers to "is this reply a lead?". */
export function ReplyDecision({ leadId, name }: { leadId: number; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useBusy();
  const [error, setError] = useState<string | null>(null);

  const decide = (write: typeof confirmReply, done: string) => start(async () => {
    setError(null);
    try {
      const res = await write(leadId);
      if ("error" in res) setError(res.error);
      else toast({ body: done, autoHideDuration: 5000 });
      router.refresh();
    } catch {
      setError("Could not save. Try again.");
    }
  });

  return (
    <div className={s.answers}>
      <button type="button" className="btn sm" disabled={pending} aria-label={`Yes, a lead: ${name}`}
        onClick={() => decide(confirmReply, "Added to the calls.")}>Yes, a lead</button>
      <button type="button" className="btn sm" disabled={pending} aria-label={`Not a lead: ${name}`}
        onClick={() => decide(dismissReply, "Closed. You will find it in Sales, under Closed.")}>Not a lead</button>
      {error && <p className={s.error} role="alert">{error}</p>}
    </div>
  );
}
