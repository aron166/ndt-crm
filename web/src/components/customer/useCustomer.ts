"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { logInteraction } from "@/app/actions/interactions";
import { useBusy } from "@/lib/use-busy";

/** What every page of a company or a person does: one write at a time with its error, and a note into the history. */
export function useCustomer(who: { companyId?: number | null; personId?: number | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [pending, start] = useBusy();

  function run(work: () => Promise<{ error?: string } | void | undefined>, then: () => void = () => router.refresh()) {
    setError(null);
    start(async () => {
      try {
        const res = await work();
        if (res?.error) { setError(res.error); return; }
        then();
      } catch { setError("Could not save. Try again."); }
    });
  }

  function addNote() {
    const sent = note;
    const fd = new FormData();
    for (const [k, v] of Object.entries({ type: "note", notes: sent.trim(), occurredAt: new Date().toISOString(), ...who })) if (v != null) fd.set(k, String(v));
    run(() => logInteraction(fd), () => { setNote((now) => (now === sent ? "" : now)); router.refresh(); });
  }
  return { error, pending, run, note, setNote, addNote, go: router.push, refresh: router.refresh };
}
