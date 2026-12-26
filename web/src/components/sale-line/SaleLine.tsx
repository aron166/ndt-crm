import { KINDS, type Kind } from "@/lib/leads/kinds";
import { PLACES, type Place } from "@/lib/work/work";
import s from "./sale-line.module.css";

/** One mark per stage, filled up to where the sale stands. A lost one has none. */
export function StageMarks({ kind }: { kind: Kind }) {
  const at = (KINDS as readonly Kind[]).indexOf(kind);
  if (at < 0) return null;
  return <span className={s.marks} data-kind={kind} aria-hidden>{KINDS.map((k, i) => <i key={k} data-s={i < at ? "done" : i === at ? "here" : undefined} />)}</span>;
}

/** The same picture for a job: agreed, booked, done, invoiced, paid. A cancelled one has no marks. */
export function WorkMarks({ place }: { place: Place }) {
  const at = (PLACES as readonly Place[]).indexOf(place);
  if (at < 0) return null;
  return <span className={s.marks} data-kind="work" aria-hidden>{PLACES.map((p, i) => <i key={p} data-s={i < at || (i === at && place === "paid") ? "done" : i === at ? "here" : undefined} />)}</span>;
}
