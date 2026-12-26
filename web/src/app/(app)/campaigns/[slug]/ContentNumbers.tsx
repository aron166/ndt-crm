"use client";
// Hand-entered numbers for one published asset of an ad or organic campaign (item 6), until a
// connector exists. Same action as the Content page (saveContentMetrics validates on the server).

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { saveContentMetrics } from "@/app/actions/marketing";
import { METRIC_KEYS, METRIC_LABEL } from "@/lib/content/metrics";
import s from "../campaigns.module.css";

/** One published item with its numbers, typed in by hand. */
export function ContentNumbers({ id, title, state, status, published, metrics }: { id: number; title: string; state: string | null; status?: string; published: boolean; metrics: Record<string, number> | null }) {
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(METRIC_KEYS.map((key) => [key, typeof metrics?.[key] === "number" ? String(metrics[key]) : ""])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await saveContentMetrics(id, vals);
      if ("error" in r && r.error) setMsg(r.error);
      else { setMsg("Saved"); router.refresh(); }
    } catch {
      setMsg("Network error, try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={s.item}>
      <span><Link href={`/marketing/${id}`} className={f.link}>{title}</Link> {state && <span className={s.state} data-s={status}>{state}</span>}</span>
      {!published ? <span className={f.hint}>Numbers can be entered once it is published.</span> : (
        <div className={s.metrics}>
          {METRIC_KEYS.map((key) => <Field key={key} label={METRIC_LABEL[key]}><input inputMode="numeric" className="input-ds" value={vals[key]} disabled={busy} onChange={(e) => setVals((v) => ({ ...v, [key]: e.target.value }))} /></Field>)}
          <div className={f.actions}><button type="button" className="btn" disabled={busy} onClick={save}>Save</button>{msg && <span className={f.muted} role="status">{msg}</span>}</div>
        </div>
      )}
    </li>
  );
}
