import Link from "next/link";
import { MAIN_STAGES } from "@/lib/leads/lifecycle";
import s from "./sale-line.module.css";

/** The CRM's one picture: a sale is a line from the first call to won. Used wherever a sale is shown. */

/** Small: how far one sale is. Says the stage in words beside it. */
export function SaleTrack({ stage, label }: { stage: string | null; label: string }) {
  const at = MAIN_STAGES.indexOf(stage as (typeof MAIN_STAGES)[number]);
  return (
    <span className={s.track}>
      {at >= 0 && (
        <span className={s.marks} aria-hidden>
          {MAIN_STAGES.map((k, i) => <i key={k} data-s={i < at ? "done" : i === at ? "here" : undefined} />)}
        </span>
      )}
      <span className={s.trackLabel}>{label}</span>
    </span>
  );
}

export interface Station { key: string; label: string; value: string; note?: string; href: string; empty: boolean }

/** Large: how many (or how much) stands at each station. Each one filters the list under it. */
export function SaleLine({ stations, current, label }: { stations: Station[]; current: string | null; label: string }) {
  return (
    <nav className={s.line} aria-label={label} style={{ "--n": stations.length } as React.CSSProperties}>
      {stations.map((st) => (
        <Link key={st.key} href={st.href} scroll={false} className={s.station} data-empty={st.empty || undefined} aria-current={st.key === current ? "true" : undefined}>
          <span className={s.value} data-long={st.value.length > 5 || undefined}>{st.value}</span>
          <span className={s.dot} aria-hidden />
          <span className={s.label}>{st.label}</span>
          {st.note && <span className={s.note}>{st.note}</span>}
        </Link>
      ))}
    </nav>
  );
}
