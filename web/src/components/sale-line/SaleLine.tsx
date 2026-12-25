import Link from "next/link";
import { KINDS, KIND_LABEL, type Kind } from "@/lib/leads/kinds";
import { PLACES, type Place } from "@/lib/work/work";
import s from "./sale-line.module.css";

/** The CRM's one picture: a sale is a line from the first call to won. Used wherever a sale is shown. */

/** One mark per stage, filled up to where the sale stands. A lost one has none. */
export function StageMarks({ kind }: { kind: Kind }) {
  const at = (KINDS as readonly Kind[]).indexOf(kind);
  if (at < 0) return null;
  return <span className={s.marks} data-kind={kind} aria-hidden>{KINDS.map((k, i) => <i key={k} data-s={i < at ? "done" : i === at ? "here" : undefined} />)}</span>;
}

/** The same picture for a job: agreed, booked, done, invoiced, paid. A cancelled one has no marks. */
export function WorkTrack({ place, label }: { place: Place; label: string }) {
  const at = (PLACES as readonly Place[]).indexOf(place);
  return (
    <span className={s.track}>
      {at >= 0 && <span className={s.marks} data-kind="work" aria-hidden>{PLACES.map((p, i) => <i key={p} data-s={i < at || (i === at && place === "paid") ? "done" : i === at ? "here" : undefined} />)}</span>}
      <span className={s.trackLabel}>{label}</span>
    </span>
  );
}

/** Small: how far one sale is, in marks and in words. */
export function SaleTrack({ kind }: { kind: Kind }) {
  return (
    <span className={s.track}>
      <StageMarks kind={kind} />
      <span className={s.trackLabel}>{KIND_LABEL[kind]}</span>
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
