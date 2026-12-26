"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { AppKeyAuditLine, AppKeyRow } from "@/app/actions/app-keys";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { KeyRow } from "./KeyRow";
import { NewKey } from "./NewKey";
import s from "./settings.module.css";

const when = (at: Date | string) => new Date(at).toLocaleString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The keys other apps use to reach the CRM. */
export function ApiKeys({ keys, log }: { keys: AppKeyRow[]; log: AppKeyAuditLine[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      {adding && <Section title="New key"><NewKey onClose={() => setAdding(false)} /></Section>}
      <Section title="Keys" count={keys.length || undefined} action={!adding && <button type="button" className="btn-text" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> New key</button>}>
        <p className={f.hint}>One for each app that reaches the CRM. Only a hash is stored: a key is shown once, when it is made.</p>
        {keys.length === 0 ? <p className={f.hint}>No keys yet.</p> : <ul className={s.keys}>{keys.map((x) => <KeyRow key={x.id} appKey={x} />)}</ul>}
      </Section>
      <Section title="Log">
        {log.length === 0 ? <p className={f.hint}>Nothing yet.</p> : (
          <ul className={f.lines}>{log.map((l) => <li key={l.id} className={f.line}><span>{l.appSlug ?? "-"}: {l.change}</span><span className={f.muted}>{when(l.at)}, {l.by ?? "unknown"}</span></li>)}</ul>
        )}
      </Section>
    </>
  );
}
