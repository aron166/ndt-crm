import Link from "next/link";
import { ALL_KINDS, KIND_LABEL, type Kind } from "@/lib/leads/kinds";
import { moneyShort } from "@/lib/money";
import s from "./pipeline.module.css";

/** The whole pipeline on one dark panel: what it is worth, and how the leads spread over the stages. A stage filters the list. */
export function Pipeline({ label, counts, priced, current, href }: {
  label: string;
  counts: Record<Kind, { count: number; value: number }>;
  /** Leads that carry a price at all: says how far the sum can be trusted. */
  priced: number;
  current: Kind | null;
  href: (kind: Kind | null) => string;
}) {
  const total = ALL_KINDS.reduce((n, k) => n + counts[k].count, 0);
  const value = ALL_KINDS.reduce((n, k) => n + counts[k].value, 0);
  return (
    <section className={s.panel} aria-label={label}>
      <div className={s.sum}>
        <span className={s.label}>{label}</span>
        <span className={s.value}>{moneyShort(value)}</span>
        <span className={s.note}>{total} {total === 1 ? "opportunity" : "opportunities"}, {priced} with a price</span>
      </div>
      <nav className={s.stages} aria-label="Stages">
        {ALL_KINDS.map((k) => {
          const { count, value: sum } = counts[k];
          return (
            <Link key={k} href={href(k === current ? null : k)} scroll={false} className={s.stage} data-kind={k} data-empty={count === 0 || undefined} aria-current={k === current ? "true" : undefined}>
              <span className={s.count}>{count}</span>
              <span className={s.track} aria-hidden><i style={{ width: `${total ? (count / total) * 100 : 0}%` }} /></span>
              <span className={s.name}>{KIND_LABEL[k]}</span>
              <span className={s.stageSum}>{sum > 0 ? moneyShort(sum) : ""}</span>
            </Link>
          );
        })}
      </nav>
    </section>
  );
}
