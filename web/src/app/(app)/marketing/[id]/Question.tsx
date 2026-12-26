"use client";

import { useState } from "react";
import { setContentCheck } from "@/app/actions/content";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import { en } from "@/lib/en";
import s from "./review.module.css";
import { useRun } from "./use-run";

const FOR: Record<string, string> = { aron: UI.checkForAron, peter: UI.checkForPeter, either: UI.checkForEither };
const STATE: Record<string, string> = { open: UI.checkStateOpen, resolved: UI.checkStateResolved, waived: UI.checkStateWaived };

/** One question: answer it, set it aside with a reason, or open it again. */
export function Question({ check }: { check: ReviewPageData["checks"][number] }) {
  const { busy, error, setError, run } = useRun();
  const [asking, setAsking] = useState<"resolved" | "waived" | null>(null);
  const [text, setText] = useState("");
  const open = check.state === "open";
  const close = () => { setAsking(null); setText(""); };
  const save = (state: "open" | "resolved" | "waived", answer?: string) => run(() => setContentCheck({ checkId: check.id, state, text: answer }), close);
  const start = (state: "resolved" | "waived") => { setError(null); setText(""); setAsking(state); };
  return (
    <li className={s.item}>
      <p className={open ? f.strong : undefined}>{en(check.question)}</p>
      <p className={open ? s.warn : f.muted}>{STATE[check.state] ?? check.state}, for {(FOR[check.forWhom] ?? check.forWhom).replace("Either", "either of you")}{check.source === "import" ? ", imported" : ""}</p>
      {check.answer && <p>{en(check.answer)}{check.resolvedBy && <span className={f.muted}>, {check.resolvedBy}</span>}</p>}
      {asking ? (
        <div className={f.form}>
          <Field label={asking === "resolved" ? UI.checkAnswer : UI.checkWaiveReason}><textarea className="input-ds" rows={2} autoFocus value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className={f.actions}>
            <button type="button" className="btn primary" disabled={busy || text.trim().length < 2} onClick={() => save(asking, text.trim())}>{asking === "resolved" ? "Save answer" : UI.checkWaive}</button>
            <button type="button" className="btn" disabled={busy} onClick={close}>{UI.cancel}</button>
          </div>
        </div>
      ) : (
        <div className={f.actions}>
          {open ? <>
            <button type="button" className="btn-text" disabled={busy} onClick={() => start("resolved")}>{UI.checkResolve}</button>
            <button type="button" className="btn-text" disabled={busy} onClick={() => start("waived")}>{UI.checkWaive}</button>
          </> : <button type="button" className="btn-text" disabled={busy} onClick={() => save("open")}>{UI.checkReopen}</button>}
        </div>
      )}
      {error && <p className={f.error} role="alert">{error}</p>}
    </li>
  );
}
