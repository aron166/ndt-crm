"use client";

import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { callResultsFor, type CallOutcomeKey } from "@/lib/leads/outcomes";
import { LOST_REASON_LABEL, type LostReason } from "@/lib/leads/lifecycle";
import { callbackChoices } from "@/lib/leads/next-move";
import { localInputToIso } from "../booking/booking-view";
import pad from "../detail/lead.module.css";
import s from "./lead2.module.css";

// The reasons people give on a call. The rest of the list stays in "Szakasz váltása".
const REASONS: LostReason[] = ["no_need", "price", "chose_competitor", "did_in_house", "project_cancelled", "not_our_service", "unqualified"];
const SHORT: Partial<Record<LostReason, string>> = { price: "Drága", unqualified: "Nem nekünk való" }; // PROPOSAL copy

export interface CallAnswer { outcome: CallOutcomeKey; callbackAt?: string; lostCode?: LostReason; lostReason?: string }

/** During and after the call: one note, one set of results. Every result is one tap; two of them ask one more thing. */
export function CallMode({ stage, accepts, guide, note, pending, onNote, onAnswer, onCancel }: {
  stage: string;
  /** The offer "Elfogadta" is about; true = one made outside the CRM, false = nothing went out, so nothing to accept. */
  accepts: string | boolean;
  /** What to say, above the note. */
  guide?: React.ReactNode;
  note: string;
  pending: boolean;
  onNote: (v: string) => void;
  onAnswer: (a: CallAnswer) => void;
  onCancel: () => void;
}) {
  const [asking, setAsking] = useState<"callback_requested" | "not_interested" | null>(null);
  const [other, setOther] = useState("");
  const asks = (k: CallOutcomeKey): k is "callback_requested" | "not_interested" => k === "callback_requested" || k === "not_interested";
  // PROPOSAL copy (whole component)
  return (
    <section className={s.callMode} aria-label="Hívás">
      {guide}
      <label className={s.field}>
        Jegyzet (nem kötelező)
        <Textarea className={s.note} rows={3} value={note} onChange={(e) => onNote(e.target.value)} placeholder="Mit mondott?" />
      </label>
      <h2 className={s.h2}>Mi lett a hívás vége?</h2>
      <div className={pad.pad} role="group" aria-label="A hívás eredménye">
        {callResultsFor(stage).filter((r) => r.key !== "offer_accepted" || accepts).map((r) => (
          <button
            key={r.key} type="button" disabled={pending} aria-expanded={asks(r.key) ? asking === r.key : undefined}
            onClick={() => { if (asks(r.key)) setAsking(asking === r.key ? null : r.key); else onAnswer({ outcome: r.key }); }}
          >
            {r.label}
            {r.key === "offer_accepted" && typeof accepts === "string" && <small className={s.hint}>{accepts}</small>}
          </button>
        ))}
      </div>
      {asking === "callback_requested" && (
        <div className={s.ask}>
          <h3 className={s.h3}>Mikor hívjuk?</h3>
          <div className={pad.pad}>
            {callbackChoices(new Date()).map((c) => (
              <button key={c.label} type="button" disabled={pending} onClick={() => onAnswer({ outcome: "callback_requested", callbackAt: localInputToIso(`${c.day}T${c.time}`)! })}>{c.label}</button>
            ))}
          </div>
          <div className={s.controls}>
            <label className={s.field}>
              Más időpont
              <Input type="datetime-local" value={other} onChange={(e) => setOther(e.target.value)} />
            </label>
            <Button type="button" variant="outline" disabled={pending || !localInputToIso(other)} onClick={() => onAnswer({ outcome: "callback_requested", callbackAt: localInputToIso(other)! })}>Mentés</Button>
          </div>
        </div>
      )}
      {asking === "not_interested" && (
        <div className={s.ask}>
          <h3 className={s.h3}>Miért nem?</h3>
          <div className={pad.pad}>
            {REASONS.map((r) => (
              <button key={r} type="button" disabled={pending} onClick={() => onAnswer({ outcome: r === "unqualified" ? "disqualified" : "not_interested", lostCode: r, lostReason: LOST_REASON_LABEL[r] })}>
                {SHORT[r] ?? LOST_REASON_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
      )}
      <button type="button" className={`${s.linkBtn} ${s.more}`} onClick={onCancel}>Mégsem hívtam</button>
    </section>
  );
}
