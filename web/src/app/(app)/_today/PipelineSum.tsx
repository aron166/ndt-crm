import Link from "next/link";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import { KIND_LABEL } from "@/lib/leads/kinds";
import { moneyShort } from "@/lib/money";
import { parseQuery, tableHref } from "../leads/table/rows";
import type { Pipeline } from "./open-leads";
import s from "./pipeline-sum.module.css";

/** What the open sales are worth, on one line cut by stage. The same rows and sums as the list on /leads. */
export function PipelineSum({ stages, count, priced, sum }: Pipeline) {
  const [value, unit] = moneyShort(sum).split(/ (?=Ft$)/);
  const note = priced < count ? `${count - priced} unpriced` : `${count} open`;
  return (
    <BandPart title="Open pipeline, net" note={note}>
      <div className={s.sum}><Sum value={value} unit={unit} /></div>
      <div className={s.line} aria-hidden>{stages.filter((x) => x.value > 0).map((x) => <i key={x.kind} data-kind={x.kind} style={{ flexGrow: x.value }} />)}</div>
      <ul className={s.stages} aria-label="Stages">
        {stages.map((x) => (
          <li key={x.kind}>
            <Link href={tableHref(parseQuery({}), { kind: x.kind })} data-none={x.count === 0 || undefined}>
              <i data-kind={x.kind} aria-hidden /><span>{KIND_LABEL[x.kind]}</span><span className={s.n}>{x.count}</span>
              <b>{x.value > 0 ? moneyShort(x.value) : x.count > 0 ? "No price" : ""}</b>
            </Link>
          </li>
        ))}
      </ul>
    </BandPart>
  );
}
