import Link from "next/link";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import { isClosed, KIND_LABEL, KINDS, type Kind } from "@/lib/leads/kinds";
import { moneyShort } from "@/lib/money";
import { parseQuery, tableHref } from "../leads/table/rows";
import s from "./pipeline-sum.module.css";

const STAGES = KINDS.filter((kind) => !isClosed({ kind }));

/** What the open sales are worth, on one line cut by stage. The same rows and sums as the list on /leads. */
export function PipelineSum({ kinds, count, priced }: { kinds: Record<Kind, { count: number; value: number }>; count: number; priced: number }) {
  const total = STAGES.reduce((n, k) => n + kinds[k].value, 0), [value, unit] = moneyShort(total).split(/ (?=Ft$)/);
  const note = priced < count ? `${count - priced} ${count - priced === 1 ? "has" : "have"} no price` : `${count} ${count === 1 ? "opportunity" : "opportunities"}`;
  return (
    <BandPart title="Open pipeline" note={note}>
      <div className={s.sum}><Sum value={value} unit={unit} /></div>
      <div className={s.line} aria-hidden>{STAGES.filter((k) => kinds[k].value > 0).map((k) => <i key={k} data-kind={k} style={{ flexGrow: kinds[k].value }} />)}</div>
      <ul className={s.stages} aria-label="Stages">
        {STAGES.map((k) => (
          <li key={k}>
            <Link href={tableHref(parseQuery({}), { kind: k })} data-none={kinds[k].count === 0 || undefined}>
              <i data-kind={k} aria-hidden /><span>{KIND_LABEL[k]}</span><span className={s.n}>{kinds[k].count}</span>
              <b>{kinds[k].value > 0 ? moneyShort(kinds[k].value) : kinds[k].count > 0 ? "No price" : ""}</b>
            </Link>
          </li>
        ))}
      </ul>
    </BandPart>
  );
}
