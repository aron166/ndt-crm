"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setContentCheck } from "@/app/actions/content";
import f from "@/components/frame/form.module.css";
import { A } from "@/lib/assistant/labels";
import { UI } from "@/lib/content/labels";
import type { DecisionRow } from "@/lib/content/queries";
import { en } from "@/lib/en";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import c from "../content.module.css";
import s from "./question.module.css";

const SOURCE: Record<string, string> = { rule: UI.decisionsFromRule, decision: UI.decisionsFromDecision, import: UI.decisionsFromImport };

/** One open question: what it holds up and how long. Its answer opens under it. */
export function Question({ row }: { row: DecisionRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));
  const disabled = busy || text.trim().length < 2;

  function submit(state: "resolved" | "waived") {
    setError(null);
    run(async () => {
      const res = await setContentCheck({ checkId: row.checkId, state, text: text.trim() });
      if (!res.ok) return setError(res.error);
      setText("");
      router.refresh();
    });
  }

  return (
    <li id={String(row.checkId)} className={s.item}>
      <div className={s.words}>
        <p className={f.strong}>{en(row.question)}</p>
        <p className={f.muted}>
          <Link href={`/marketing/${row.item.id}`} className={f.link}>{row.item.title}</Link>, {(SOURCE[row.source] ?? UI.decisionsFromManual).toLowerCase()}, <span className={row.daysWaiting > 3 ? c.late : undefined}>{UI.decisionsWaited(row.daysWaiting).toLowerCase()}</span>
        </p>
      </div>
      {!open && <button type="button" className="btn sm" onClick={() => setOpen(true)}>{UI.checkResolve}<span className="sr-only">: {en(row.question)}</span></button>}
      {open && (
        <div className={s.answer}>
          <textarea aria-label={en(row.question)} placeholder={UI.decisionsAnswerPlaceholder} value={text} onChange={(e) => setText(e.target.value)} rows={2} className="input-ds" autoFocus />
          {error && <p className={f.error} role="alert">{error}</p>}
          <div className={f.actions}>
            <button type="button" disabled={disabled} onClick={() => submit("resolved")} className="btn primary">{UI.checkResolve}</button>
            <button type="button" disabled={disabled} onClick={() => submit("waived")} className="btn">{UI.checkWaive}</button>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("assistant:focus", { detail: { itemId: row.item.id } }))} className="btn ghost">{A.askAbout}</button>
            <button type="button" onClick={() => setOpen(false)} className="btn">{UI.cancel}</button>
          </div>
        </div>
      )}
    </li>
  );
}
