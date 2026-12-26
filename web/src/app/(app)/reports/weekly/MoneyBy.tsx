import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import type { MoneyLine } from "@/lib/reports/compare";
import { money } from "@/lib/money";

/** Where the money of this period came from: one short list for each cut that knows a name. */
export function MoneyBy({ lines }: { lines: MoneyLine[] }) {
  return [...new Set(lines.map((l) => l.by))].map((by) => (
    <Section key={by} title={`Money by ${by}`}>
      <ul className={f.lines}>
        {lines.filter((l) => l.by === by).map((l) => (
          <li key={l.key} className={f.line}>
            <span>{l.label}</span>
            <span className={f.num}>
              {l.jobs > 0 && <span style={{ display: "block" }}>{l.jobs} {l.jobs === 1 ? "job" : "jobs"}, {money(l.jobsValue)}</span>}
              {l.won > 0 && <span className={f.muted} style={{ display: "block" }}>{l.won} won, {money(l.wonValue)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  ));
}
