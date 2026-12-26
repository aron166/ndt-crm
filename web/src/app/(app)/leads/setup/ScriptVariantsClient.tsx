"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveScriptVariants } from "@/app/actions/leads";
import { en } from "@/lib/en";
import { displayScriptLabel, isPlaceholderText } from "@/lib/leads/placeholder";
import { FormError } from "@/components/ui/FormError";
import { Section } from "@/components/frame/Section";
import m from "./setup.module.css";
import { formatScriptBlocks, type ScriptVariant } from "@/lib/leads/scripts";
import { CALL_OUTCOMES } from "@/lib/leads/outcomes";
import type { ScriptStatRow } from "@/lib/leads/script-stats";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function ScriptVariantsClient({
  variants,
  stats,
}: {
  variants: ScriptVariant[];
  stats: ScriptStatRow[];
}) {
  const router = useRouter();
  const [text, setText] = useState(formatScriptBlocks(variants));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const res = await saveScriptVariants(text);
      if ("error" in res) { setError(res.error); return; }
      router.refresh();
    });
  }

  const hasData = stats.some((s) => s.calls > 0);

  const shown = stats.filter((r) => r.calls > 0);
  return (
    <>
      <Section title="Call scripts" count={variants.length || "none yet"}>
        <p className={m.hint} id="script-format">First line of a block: id|name. Under it the text. A line with <code>---</code> between two blocks, at most 5.</p>
        {variants.some((v) => isPlaceholderText(v.body) || isPlaceholderText(v.label)) && <p className={m.warn}>There are placeholders among them: the real text is still missing.</p>}
        <textarea rows={12} aria-label="Call scripts" aria-describedby="script-format" value={text} onChange={(e) => setText(e.target.value)} className={`input-ds font-mono-ndt ${m.scripts}`} />
        <FormError>{error}</FormError>
        <div className={m.actions}><button type="button" className="btn primary" onClick={handleSave} disabled={isPending}>{isPending ? "Saving…" : "Save scripts"}</button></div>
      </Section>
      <Section title="Script results" count="last 90 days">
        {!hasData ? <p className={m.hint}>No calls with a script yet.</p> : (
          <>
            <div className={m.wide}>
              <table className={m.numbers}>
                <thead><tr><th scope="col">Result</th>{shown.map((r) => <th key={r.key} scope="col">{en(displayScriptLabel(r.label))}</th>)}</tr></thead>
                <tbody>
                  <tr><th scope="row">Calls</th>{shown.map((r) => <td key={r.key}>{r.calls}</td>)}</tr>
                  {CALL_OUTCOMES.map((o) => <tr key={o.key}><th scope="row">{en(o.label)}</th>{shown.map((r) => <td key={r.key}>{r.byOutcome[o.key] ?? 0}</td>)}</tr>)}
                  <tr><th scope="row">Demo rate</th>{shown.map((r) => <td key={r.key}>{r.reached < 10 ? "-" : `${(r.demoRate * 100).toFixed(1)}%`}</td>)}</tr>
                </tbody>
              </table>
            </div>
            {shown.some((r) => r.reached < 10) && <p className={m.hint}>The demo rate shows from 10 reached calls.</p>}
          </>
        )}
      </Section>
    </>
  );
}
