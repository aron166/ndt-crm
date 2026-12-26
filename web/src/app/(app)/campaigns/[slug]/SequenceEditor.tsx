"use client";
// Sequence editor (item 4): add, remove and reorder steps; kinds e-mail, call and a wait in working
// days; a condition per touch from a small fixed set; each touch links its asset from the content
// approval pipeline. The server re-checks the order rule (e-mail first for prospect audiences).

import { ArrowDown, ArrowUp, X } from "lucide-react";
import f from "@/components/frame/form.module.css";
import { assetStateLabel, type SeqRow } from "@/lib/campaigns/labels";
import type { AssetState } from "@/lib/campaigns/hub";
import s from "../campaigns.module.css";

export const CONDITION_LABEL: Record<string, string> = {
  all: "everyone",
  no_reply: "no reply yet",
  replied: "replied (call those who replied)",
  no_answer: "did not answer the last call",
};
const KIND_LABEL = { email: "Email", call: "Call", wait: "Wait" } as const;

export function SequenceEditor({ rows, onChange, touchKinds, assets, emailFirst }: {
  rows: SeqRow[]; onChange: (r: SeqRow[]) => void; touchKinds: ("email" | "call")[]; assets: AssetState[];
  /** Prospect audiences: the first touch must be the e-mail (Áron's order). */
  emailFirst: boolean;
}) {
  const set = (i: number, r: SeqRow) => onChange(rows.map((x, j) => (j === i ? r : x)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const firstTouch = rows.find((r) => r.kind !== "wait");
  const orderWarning = emailFirst && firstTouch && firstTouch.kind !== "email" ? "For prospects the first step is the email; a call only comes after it." : null;
  let n = 0;

  return (
    <div>
      <ol className={s.steps} aria-label="Sequence steps">
        {rows.map((r, i) => {
          const label = r.kind === "wait" ? "wait" : `Step ${++n}`;
          return (
            <li key={i} className={s.step}>
              <span className={s.no}>{r.kind === "wait" ? "" : n}</span>
              <div className={s.edit}>
                <span className={f.strong}>{KIND_LABEL[r.kind]}</span>
                {r.kind === "wait" ? (
                  <label>
                    <input aria-label={`Row ${i + 1} wait in working days`} className="input-ds" type="number" min={1} max={60}
                      value={r.days} onChange={(e) => set(i, { kind: "wait", days: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })} />
                    working days
                  </label>
                ) : (
                  <>
                    <select aria-label={`${label} recipients`} className="input-ds" value={r.condition} onChange={(e) => set(i, { ...r, condition: e.target.value as typeof r.condition })}>
                      {Object.entries(CONDITION_LABEL).filter(([v]) => v !== "no_answer" || rows.slice(0, i).some((x) => x.kind === "call")).filter(([v]) => v !== "replied" || r.kind === "call").map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    <select aria-label={`${label} content`} className="input-ds" value={r.content_item_id ?? ""} onChange={(e) => set(i, { ...r, content_item_id: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">no content</option>
                      {assets.map((a) => <option key={a.id} value={a.id}>{a.title}{a.version ? ` v${a.version}` : ""} ({assetStateLabel(a.status)})</option>)}
                    </select>
                  </>
                )}
              </div>
              <span className={s.moves}>
                <button type="button" className="btn ghost sm icon" aria-label={`Move row ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp aria-hidden /></button>
                <button type="button" className="btn ghost sm icon" aria-label={`Move row ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown aria-hidden /></button>
                <button type="button" className="btn ghost sm icon" aria-label={`Delete row ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><X aria-hidden /></button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className={f.actions}>
        {touchKinds.map((t) => (
          <button key={t} type="button" className="btn sm" disabled={rows.filter((x) => x.kind !== "wait").length >= 20}
            onClick={() => onChange([...rows, { kind: t, condition: rows.some((x) => x.kind !== "wait") ? "no_reply" : "all", content_item_id: null }])}>
            + {KIND_LABEL[t]}
          </button>
        ))}
        <button type="button" className="btn sm" disabled={rows.length >= 40} onClick={() => onChange([...rows, { kind: "wait", days: 2 }])}>+ Wait</button>
      </div>
      <p className={`${f.hint} ${s.after}`}>There is no opened condition: opens are not tracked. A reply stops further emails; weekends do not count.</p>
      {orderWarning && <p className={f.error} role="alert">{orderWarning}</p>}
    </div>
  );
}
