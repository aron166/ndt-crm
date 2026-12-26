"use client";

import { useState } from "react";
import { addContentCheck } from "@/app/actions/content";
import { Field } from "@/components/frame/Field";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import { Question } from "./Question";
import { useRun } from "./use-run";

/** What has to be cleared up before this can go live, and what was already answered. */
export function Questions({ itemId, checks }: { itemId: number; checks: ReviewPageData["checks"] }) {
  const { busy, error, run } = useRun();
  const [adding, setAdding] = useState(false);
  const [question, setQuestion] = useState("");
  const [forWhom, setForWhom] = useState<"aron" | "peter" | "either">("either");
  const add = () => run(() => addContentCheck({ itemId, question: question.trim(), forWhom }), () => { setQuestion(""); setAdding(false); });
  return (
    <Section title="Questions" count={checks.length || undefined} action={!adding && <button type="button" className="btn-text" onClick={() => setAdding(true)}>Add</button>}>
      {adding && (
        <div className={f.form}>
          <Field label={UI.checkAddPlaceholder}><textarea className="input-ds" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} autoFocus /></Field>
          <Field label={UI.checkFor}>
            <select className="input-ds" value={forWhom} onChange={(e) => setForWhom(e.target.value as typeof forWhom)}>
              <option value="either">{UI.checkForEither}</option>
              <option value="aron">{UI.checkForAron}</option>
              <option value="peter">{UI.checkForPeter}</option>
            </select>
          </Field>
          {error && <p className={f.error} role="alert">{error}</p>}
          <div className={f.actions}>
            <button type="button" className="btn primary" disabled={busy || question.trim().length < 3} onClick={add}>Add question</button>
            <button type="button" className="btn" disabled={busy} onClick={() => { setAdding(false); setQuestion(""); }}>{UI.cancel}</button>
          </div>
        </div>
      )}
      {checks.length === 0 && !adding ? <p className={f.hint}>No questions.</p> : <ul className={f.lines}>{checks.map((c) => <Question key={c.id} check={c} />)}</ul>}
    </Section>
  );
}
