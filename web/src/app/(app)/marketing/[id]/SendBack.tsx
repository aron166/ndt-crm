"use client";

import { useState } from "react";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { UI, VERDICT_ACTION } from "@/lib/content/labels";
import { REVIEW_REASONS, REVIEW_REASON_LABEL } from "@/lib/content/reasons";

/** Sending content back needs a reason and a few words. */
export function SendBack({ verdict, busy, onSend, onCancel }: { verdict: "changes" | "rewrite"; busy: boolean; onSend: (comment: string, reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  return (
    <div className={f.form} role="group" aria-label={VERDICT_ACTION[verdict]}>
      <Field label={UI.reasonLabel}>
        <select className="input-ds" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus>
          <option value="">{UI.reasonPick}</option>
          {REVIEW_REASONS.map((r) => <option key={r} value={r}>{REVIEW_REASON_LABEL[r]}</option>)}
        </select>
      </Field>
      <Field label={UI.commentLabel}><textarea className="input-ds" rows={3} placeholder={UI.commentRequired} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <div className={f.actions}>
        <button type="button" className="btn primary" disabled={busy || comment.trim().length < 3 || !reason} onClick={() => onSend(comment.trim(), reason)}>Send back</button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>{UI.cancel}</button>
      </div>
    </div>
  );
}
