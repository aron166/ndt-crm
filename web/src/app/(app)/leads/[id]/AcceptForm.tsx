"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { offerLabel, type OfferRef } from "@/lib/leads/next-move";
import { ACCEPTED_VIA, ACCEPTED_VIA_LABEL, PROOF_MAX, PROOF_MIN, type AcceptedVia } from "@/lib/work/work";
import s from "@/components/customer/form.module.css";

const ASK: Record<AcceptedVia, string> = {
  call: "What did they say?", email: "Copy their reply here", signed: "Who signed it, and when?", in_person: "What did they say, and who was there?",
};

/** They said yes: to which offer, and how. Without proof there is no job. */
export function AcceptForm({ offers, via: first, note: said, pending, onSave, onCancel }: {
  /** Every offer they hold, the last one first. */
  offers: OfferRef[];
  /** Set when it was said on the call that is open. */
  via?: AcceptedVia;
  note?: string;
  pending: boolean;
  onSave: (quoteId: number, proof: { via: AcceptedVia; note: string }) => void;
  onCancel: () => void;
}) {
  const [id, setId] = useState(offers[0]?.id);
  const [via, setVia] = useState<AcceptedVia | null>(first ?? null);
  const [note, setNote] = useState(said ?? "");
  const offer = offers.find((o) => o.id === id) ?? offers[0];
  if (!offer) return null;
  return (
    <form className={s.form} aria-label="They accepted" onSubmit={(e) => { e.preventDefault(); if (via) onSave(offer.id, { via, note: note.trim() }); }}>
      {offers.length === 1 ? <p className={s.said}>{offerLabel(offer)}</p> : (
        <label className={s.field}>
          Which offer?
          <select className="input-ds" value={offer.id} onChange={(e) => setId(Number(e.target.value))}>{offers.map((o) => <option key={o.id} value={o.id}>{offerLabel(o)}</option>)}</select>
        </label>
      )}
      <div className={s.field}>
        <span id="accept-how">How did they say yes?</span>
        <div className={s.choices} role="group" aria-labelledby="accept-how">
          {ACCEPTED_VIA.map((v) => <button key={v} type="button" aria-pressed={v === via} onClick={() => setVia(v)}>{ACCEPTED_VIA_LABEL[v]}</button>)}
        </div>
      </div>
      {via && <label className={s.field}>{ASK[via]}<Textarea autoFocus required rows={3} minLength={PROOF_MIN} maxLength={PROOF_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
      {via === "signed" && <p className={s.hint}>You can add a photo or a scan of the paper on the job, right after this.</p>}
      <p className={s.hint}>{offer.demo ? "This makes a demo job. The opportunity stays open until you know what they decide after it." : "This closes the opportunity as accepted and makes the job."}</p>
      <div className={s.end}>
        <Button type="submit" disabled={pending || !via || note.trim().length < PROOF_MIN}>{pending ? "Saving…" : offer.demo ? "Confirm the demo" : "Confirm, make the job"}</Button>
        <Button type="button" variant="outline" data-close disabled={pending} onClick={onCancel}>Back</Button>
      </div>
    </form>
  );
}
