"use client";

// PROPOSAL copy, not approved
import { useState } from "react";
import k from "@/components/astryx/page.module.css";
import { decideStageProposal } from "@/app/actions/stage-proposals";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

export function ProposalActions({ id }: { id: number }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const decide = (d: "accept" | "reject") =>
    start(async () => {
      const r = await decideStageProposal(id, d, note);
      setError("error" in r ? r.error : null);
    });
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={1000} aria-label="Note" disabled={pending} />
      <button type="button" className={`${k.btn} ${k.btnPrimary}`} disabled={pending} onClick={() => decide("accept")}>Accept</button>
      <button type="button" className={k.btn} disabled={pending} onClick={() => decide("reject")}>Reject</button>
      {error && <span role="alert" style={{ color: "var(--ui-danger-text)" }}>{en(error)}</span>}
    </div>
  );
}
