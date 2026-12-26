import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import type { MoneyLine } from "@/lib/reports/compare";
import { money } from "@/lib/money";

/** Where the money of this period came from: one short list for each cut that knows a name. */
export function MoneyBy({ lines }: { lines: MoneyLine[] }) {
  return [...new Set(lines.map((l) => l.by))].map((by) => (
    <Section key={by} title={`Won by ${by}, net`}>
      <ul className={f.lines}>
        {lines.filter((l) => l.by === by).map((l) => (
          <li key={l.key} className={f.line}>
            <span>{l.label} <span className={f.muted}>{l.won}</span></span>
            <span className={f.num}>{money(l.wonValue)}</span>
          </li>
        ))}
      </ul>
    </Section>
  ));
}
