"use client";

import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { callResultsFor, type CallOutcomeKey } from "@/lib/leads/outcomes";
import { LOST_REASON_LABEL, LOST_REASON_LABEL_HU, type LostReason } from "@/lib/leads/lifecycle";
import { callbackChoices } from "@/lib/leads/next-move";
import { localInputToIso } from "../booking/booking-view";
import pad from "../detail/lead.module.css";
import { en } from "@/lib/en";
import s from "./lead2.module.css";

// The reasons people give on a call. The rest of the list stays in "Change stage".
const REASONS: LostReason[] = ["no_need", "price", "chose_competitor", "did_in_house", "project_cancelled", "not_our_service", "unqualified"];
const SHORT: Partial<Record<LostReason, string>> = { price: "Too expensive", unqualified: "Not for us" };

export interface CallAnswer { outcome: CallOutcomeKey; callbackAt?: string; lostCode?: LostReason; lostReason?: string }

/** During and after the call: one note, one set of results. Every result is one tap; two of them ask one more thing. */
export function CallMode({ stage, accepts, guide, note, pending, onNote, onAnswer, onCancel }: {
  stage: string;
  /** The offer "Accepted" is about; true = one made outside the CRM, false = nothing went out, so nothing to accept. */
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
  return (
    <section className={s.callMode} aria-label="Call">
      {guide}
      <label className={s.field}>
        Note (optional)
        <Textarea className={s.note} rows={3} value={note} onChange={(e) => onNote(e.target.value)} placeholder="What did they say?" />
      </label>
      <h2 className={s.h2}>How did the call end?</h2>
      <div className={pad.pad} role="group" aria-label="Call result">
        {callResultsFor(stage).filter((r) => r.key !== "offer_accepted" || accepts).map((r) => (
          <button
            key={r.key} type="button" disabled={pending} aria-expanded={asks(r.key) ? asking === r.key : undefined}
            onClick={() => { if (asks(r.key)) setAsking(asking === r.key ? null : r.key); else onAnswer({ outcome: r.key }); }}
          >
{en(r.label)}
            {r.key === "offer_accepted" && typeof accepts === "string" && <small className={s.hint}>{accepts}</small>}
          </button>
        ))}
      </div>
      {asking === "callback_requested" && (
        <div className={s.ask}>
          <h3 className={s.h3}>When do we call?</h3>
          <div className={pad.pad}>
            {callbackChoices(new Date()).map((c) => (
              <button key={c.label} type="button" disabled={pending} onClick={() => onAnswer({ outcome: "callback_requested", callbackAt: localInputToIso(`${c.day}T${c.time}`)! })}>{c.label}</button>
            ))}
          </div>
          <div className={s.controls}>
            <label className={s.field}>
              Another time
              <Input type="datetime-local" value={other} onChange={(e) => setOther(e.target.value)} />
            </label>
            <Button type="button" variant="outline" disabled={pending || !localInputToIso(other)} onClick={() => onAnswer({ outcome: "callback_requested", callbackAt: localInputToIso(other)! })}>Save</Button>
          </div>
        </div>
      )}
      {asking === "not_interested" && (
        <div className={s.ask}>
          <h3 className={s.h3}>Why not?</h3>
          <div className={pad.pad}>
            {REASONS.map((r) => (
              <button key={r} type="button" disabled={pending} onClick={() => onAnswer({ outcome: r === "unqualified" ? "disqualified" : "not_interested", lostCode: r, lostReason: LOST_REASON_LABEL_HU[r] })}>
                {SHORT[r] ?? LOST_REASON_LABEL[r]}
              </button>
            ))}
          </div>
        </div>
      )}
      <button type="button" className={`${s.linkBtn} ${s.more}`} onClick={onCancel}>I did not call</button>
    </section>
  );
}
