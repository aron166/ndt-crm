"use client";

import { useState } from "react";
import { publishContent, saveContentMetrics } from "@/app/actions/marketing";
import { Field } from "@/components/frame/Field";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { METRIC_KEYS, METRIC_LABEL } from "@/lib/content/metrics";
import type { ReviewPageData } from "@/lib/content/queries";
import { CopyText } from "../CopyText";
import { isHttpUrl } from "./parts";
import { useRun } from "./use-run";

/** After approval: the text to copy, where it was published, and its numbers. */
export function Published({ item, text }: { item: ReviewPageData["item"]; text: string }) {
  const { busy, error, run } = useRun();
  const [url, setUrl] = useState(item.externalUrl ?? "");
  const [numbers, setNumbers] = useState<Record<string, string>>(() => Object.fromEntries(METRIC_KEYS.map((key) => [key, item.metrics?.[key]?.toString() ?? ""])));
  const [saved, setSaved] = useState(false);
  const saveNumbers = () => run(
    () => saveContentMetrics(item.id, Object.fromEntries(METRIC_KEYS.filter((key) => numbers[key] !== "" && !Number.isNaN(Number(numbers[key]))).map((key) => [key, Number(numbers[key])]))),
    () => setSaved(true),
  );
  return (
    <Section title={item.externalUrl ? "Published" : "Publish"} action={<CopyText text={text} />}>
      <div className={f.form}>
        <Field label="Where it is published" hint={item.externalUrl && isHttpUrl(item.externalUrl) ? <a href={item.externalUrl} target="_blank" rel="noopener noreferrer" className={f.link}>Open</a> : undefined}>
          <input className="input-ds" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <div><button type="button" className="btn" disabled={busy || !isHttpUrl(url) || url.trim() === item.externalUrl} onClick={() => run(() => publishContent(item.id, url.trim()))}>{item.externalUrl ? "Save address" : "Mark as published"}</button></div>
        {item.externalUrl && (
          <>
            <div className={f.grid} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))" }}>
              {METRIC_KEYS.map((key) => <Field key={key} label={METRIC_LABEL[key]}><input className="input-ds" type="number" min={0} inputMode="numeric" value={numbers[key]} onChange={(e) => { setSaved(false); setNumbers((all) => ({ ...all, [key]: e.target.value })); }} /></Field>)}
            </div>
            <div className={f.actions}><button type="button" className="btn" disabled={busy} onClick={saveNumbers}>Save numbers</button>{saved && <span className={f.ok} role="status">Saved.</span>}</div>
          </>
        )}
        {error && <p className={f.error} role="alert">{error}</p>}
      </div>
    </Section>
  );
}
