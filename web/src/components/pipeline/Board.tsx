import Link from "next/link";
import type { Kind } from "@/lib/leads/kinds";
import { moneyShort } from "@/lib/money";
import s from "./pipeline.module.css";

export interface BoardStage { key: string; label: string; count: number; value: number; href: string; /** Which stage colour its line has. */ tone: Kind }

/** One dark panel: what it is all worth, and how it spreads over the stages. A stage filters the list under it. Sales and jobs share it. */
export function Board({ label, value, note, stages, current }: { label: string; value: number; note: string; stages: BoardStage[]; current: string | null }) {
  const total = stages.reduce((n, st) => n + st.count, 0);
  return (
    <section className={s.panel} aria-label={label}>
      <div className={s.sum}>
        <span className={s.label}>{label}</span>
        <span className={s.value}>{moneyShort(value)}</span>
        <span className={s.note}>{note}</span>
      </div>
      <nav className={s.stages} aria-label="Stages" style={{ "--n": stages.length } as React.CSSProperties}>
        {stages.map((st) => (
          <Link key={st.key} href={st.href} scroll={false} className={s.stage} data-kind={st.tone} data-empty={st.count === 0 || undefined} aria-current={st.key === current ? "true" : undefined}>
            <span className={s.count}>{st.count}</span>
            <span className={s.track} aria-hidden><i style={{ width: `${total ? (st.count / total) * 100 : 0}%` }} /></span>
            <span className={s.name}>{st.label}</span>
            <span className={s.stageSum}>{st.value > 0 ? moneyShort(st.value) : ""}</span>
          </Link>
        ))}
      </nav>
    </section>
  );
}
