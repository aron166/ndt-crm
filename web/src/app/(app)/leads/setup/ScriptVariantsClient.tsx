"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { saveScriptVariants } from "@/app/actions/leads";
import { en } from "@/lib/en";
import k from "@/components/astryx/page.module.css";
import m from "./setup.module.css";
import { formatScriptBlocks, type ScriptVariant } from "@/lib/leads/scripts";
import { CALL_OUTCOMES } from "@/lib/leads/outcomes";
import type { ScriptStatRow } from "@/lib/leads/script-stats";
import { useBusy } from "@/lib/use-busy";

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
  const [isPending, startTransition] = useBusy();

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const res = await saveScriptVariants(text);
      if ("error" in res) { setError(res.error); return; }
      router.refresh();
    });
  }

  const hasData = stats.some((s) => s.calls > 0);

  return (
    <section className={k.section}>
      <h2 className={k.h2}>Call script variants (A/B)</h2>
      <p className={k.muted}>
        One block = one script. First line of a block: id|name, the other lines are the script
        text. Separate blocks with a line holding only <code>---</code>. Up to 5 variants.
      </p>
      <p className={m.errorLine}>
        <AlertTriangle size={13} aria-hidden="true" /> The default scripts are placeholders until Péter and Áron write the real text.
      </p>
      <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} className={`${m.field} ${m.textarea} ${m.scriptArea} font-mono-ndt`} />

      {error && <p className={m.error}>{error}</p>}
      <div>
        <button type="button" className={`${k.btn} ${k.btnPrimary}`} onClick={handleSave} disabled={isPending}>
          {isPending ? "Saving…" : "Save"}
        </button>
      </div>

      <div>
        <div className={m.subtitle}>Results of the last 90 days</div>
        {!hasData ? (
          <p className={k.muted}>No data yet</p>
        ) : (
          <>
            <div className={k.tableWrap}>
              <table className={`${k.table} ${m.numTable}`}>
                <thead>
                  <tr>
                    <th>Script</th>
                    <th>Calls</th>
                    {CALL_OUTCOMES.map((o) => (
                      <th key={o.key}>{en(o.label)}</th>
                    ))}
                    <th>Demo rate</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td>{row.calls}</td>
                      {CALL_OUTCOMES.map((o) => (
                        <td key={o.key}>
                          {row.byOutcome[o.key] ?? 0}
                        </td>
                      ))}
                      <td>
                        {row.reached < 10 ? "-" : `${(row.demoRate * 100).toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={`${k.muted} ${m.hint}`}>
              The demo rate shows after at least 10 reached calls: with less data the number means nothing.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
