import type { CSSProperties } from "react";
import Link from "next/link";
import { moneyShort } from "@/lib/money";
import s from "./stage-line.module.css";

export type Tone = "new" | "working" | "qualified" | "offer" | "accepted" | "lost" | "todo" | "booked" | "done" | "invoiced";
export interface Stage { key: string; label: string; count: number; value: number; href: string; /** Which colour its part of the line has. */ tone: Tone }

/** One line as long as all the money, each stage as long as its share, and the stages under it. A stage filters the list below; its second tap clears it. */
export function StageLine({ stages, current }: { stages: Stage[]; current: string | null }) {
  const priced = stages.filter((st) => st.value > 0);
  return (
    <div className={s.fit}><nav className={s.root} aria-label="Stages" data-n={stages.length} style={{ "--n": stages.length } as CSSProperties}>
      <span className={s.line} aria-hidden>
        {priced.map((st) => <i key={st.key} data-tone={st.tone} data-off={(current != null && st.key !== current) || undefined} style={{ flexGrow: st.value }} />)}
      </span>
      {stages.map((st) => (
        <Link key={st.key} href={st.href} scroll={false} className={s.stage} data-tone={st.tone} data-empty={st.count === 0 || undefined} aria-current={st.key === current ? "true" : undefined}>
          <span className={s.name}>{st.label}</span>
          <span className={s.count}>{st.count}</span>
          <span className={s.sum}>{st.value > 0 && moneyShort(st.value).replace(" Ft", "")}</span>
        </Link>
      ))}
    </nav></div>
  );
}
