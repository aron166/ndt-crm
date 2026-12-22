"use client";

import { useRef, useState } from "react";
import { saveLeadQualification } from "@/app/actions/leads";
import type { CallGuide, GuideQuestion } from "@/lib/leads/call-guide";
import s from "./call-guide.module.css";

// PROPOSAL copy (whole component)
const PARTS = [["open", "Kezdés"], ["ask", "Kérdések"], ["objections", "Kifogások"], ["close", "Lezárás"]] as const;
type Part = (typeof PARTS)[number][0];

/** What to say, one part at a time, so the note and the results stay near on a phone. An answer is saved as it is given. */
export function CallGuidePanel({ leadId, guide, answers, known }: {
  leadId: number;
  guide: CallGuide;
  answers: Record<string, string>;
  /** The questions this business keeps; any other one is only said, not saved. */
  known: string[];
}) {
  const [part, setPart] = useState<Part>("open");
  const [given, setGiven] = useState(answers);
  const [error, setError] = useState<string | null>(null);
  const saved = useRef(answers);
  const kept = (q: GuideQuestion) => (q.slug && known.includes(q.slug) ? q.slug : null);
  const left = guide.ask.filter((q) => { const k = kept(q); return k && !given[k]; }).length;

  async function save(slug: string, value: string) {
    if ((saved.current[slug] ?? "") === value.trim()) return;
    setError(null);
    setGiven((g) => ({ ...g, [slug]: value }));
    // Next sends server actions one after the other, so two quick answers cannot overwrite each other.
    const res = await saveLeadQualification(leadId, { [slug]: value }).catch(() => ({ error: "Nincs kapcsolat" }));
    if ("error" in res) {
      setError(`Nem mentettük a választ: ${res.error}. Próbáld újra.`);
      setGiven((g) => ({ ...g, [slug]: saved.current[slug] ?? "" }));
    } else saved.current = { ...saved.current, [slug]: value.trim() };
  }

  return (
    <div className={s.guide}>
      <p className={s.goal}><span>Cél</span> {guide.goal}</p>
      <div className={s.parts} role="group" aria-label="A hívás részei">
        {PARTS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={part === key} onClick={() => setPart(key)}>
            {label}{key === "ask" && left > 0 && <span className={s.left}>{left}</span>}
          </button>
        ))}
      </div>
      {(part === "open" || part === "close") && <div className={s.say}>{guide[part].map((l) => <p key={l}>{l}</p>)}</div>}
      {part === "ask" && (
        <ol className={s.ask}>
          {guide.ask.map((q) => {
            const slug = kept(q);
            const value = slug ? given[slug] ?? "" : "";
            const options = q.options && value && !q.options.includes(value) ? [value, ...q.options] : q.options;
            return (
              <li key={q.say}>
                <p className={s.q}>{q.say}</p>
                {slug && options && (
                  <div className={s.options} role="group" aria-label={q.say}>
                    {options.map((o) => <button key={o} type="button" aria-pressed={o === value} onClick={() => save(slug, o === value ? "" : o)}>{o}</button>)}
                  </div>
                )}
                {slug && !options && (
                  <input
                    className={s.input} aria-label={q.say} defaultValue={answers[slug] ?? ""} placeholder="Válasz"
                    inputMode={q.type === "postcode" || q.type === "number" ? "numeric" : undefined} onBlur={(e) => save(slug, e.target.value)}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}
      {part === "objections" && (
        <div className={s.objections}>
          {guide.objections.map((o) => <details key={o.they} name="objection"><summary>{o.they}</summary><p>{o.say}</p></details>)}
        </div>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
    </div>
  );
}
