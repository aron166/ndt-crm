import type { TechnologyWordCount } from "@/lib/leads/technology-words";
import k from "@/components/astryx/page.module.css";
import m from "./setup.module.css";

// Read-only counts view, no interactivity, so this is a plain server-rendered
// component (unlike ScriptVariantsClient, which needs "use client" for its
// editable textarea + save button).
export function TechnologyWordsClient({ words }: { words: TechnologyWordCount[] }) {
  return (
    <section className={k.section}>
      <h2 className={k.h2}>Customers&apos; words for the technology</h2>
      {words.length === 0 ? (
        <p className={k.muted}>No words recorded yet.</p>
      ) : (
        <div className={k.tableWrap}>
          <table className={`${k.table} ${m.numTable}`}>
            <thead>
              <tr>
                <th>Word</th>
                <th>Times</th>
                <th>Last used</th>
              </tr>
            </thead>
            <tbody>
              {words.map((w) => (
                <tr key={w.word}>
                  <td>{w.word}</td>
                  <td>{w.count}</td>
                  <td>
                    {w.lastUsedAt ? new Date(w.lastUsedAt).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" }) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
