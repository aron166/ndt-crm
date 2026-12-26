import Link from "next/link";
import { BandPart } from "@/components/frame/BandPart";
import { axisOf, type Figure, type Money } from "@/lib/dashboard/money";
import { money, moneyShort } from "@/lib/money";
import s from "./money-months.module.css";

const short = (n: number) => moneyShort(n).replace(/ Ft$/, "");
const SERIES = [["paid", "Paid"], ["overdue", "Overdue"], ["coming", "Coming"]] as const;

/** What came in and what is still to come, month by month. Drawn with plain boxes: the numbers keep their size at every width. */
export function MoneyMonths({ m }: { m: Money }) {
  const total = (x: Money["months"][number]) => x.paid + x.overdue + x.coming;
  const last = m.months.length - 1, ticks = axisOf(Math.max(...m.months.map(total))), top = ticks.at(-1) || 1;
  const outside = [m.undated > 0 && `${moneyShort(m.undated)} has no due date`, m.later > 0 && `${moneyShort(m.later)} is due later`].filter(Boolean).join(", ");
  return (
    <BandPart title="Money by month" note={<Legend />}>
      <div className={s.body}>
        <ul className={s.figures} aria-label="To come in">
          <Row label="Overdue" f={m.overdue} late />
          <Row label="To collect" f={m.toCollect} />
          <Row label="To invoice" f={m.toInvoice} />
        </ul>
        <div className={s.chart} data-few={last < 5 || undefined} role="group" aria-label="Money by month, in forints">
          <div className={s.plot}>
            {ticks.map((t) => <span key={t} className={s.tick} style={{ bottom: `${(t / top) * 100}%` }} aria-hidden><b>{short(t).replace(/^0 Ft$/, "0")}</b></span>)}
            {m.months.map((x, i) => {
              const sum = total(x), parts = SERIES.filter(([k]) => x[k] > 0);
              const words = parts.length ? parts.map(([k, label]) => `${label} ${money(x[k])}`) : ["Nothing"];
              return (
                <div key={x.key} className={s.col} data-now={x.now || undefined} data-side={i < 2 ? "start" : i >= last - 1 ? "end" : undefined} tabIndex={0} role="img" aria-label={`${x.name}: ${words.join(", ")}`}>
                  <span className={s.bar} style={{ height: `${(sum / top) * 100}%` }}>
                    {sum > 0 && <b>{short(sum)}</b>}
                    {parts.map(([k]) => <i key={k} data-s={k} style={{ flexGrow: x[k] }} />)}
                  </span>
                  <span className={s.month}>{x.label}</span>
                  <span className={s.tip} aria-hidden><strong>{x.name}</strong>{parts.length ? parts.map(([k, label]) => <span key={k}><i data-s={k} />{label}<b>{money(x[k])}</b></span>) : <span>Nothing</span>}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <Legend under />
      {outside && <p className={s.outside}>{outside}</p>}
      <table className="sr-only">
        <caption>Money by month, in forints</caption>
        <thead><tr><th scope="col">Month</th>{SERIES.map(([k, label]) => <th key={k} scope="col">{label}</th>)}</tr></thead>
        <tbody>{m.months.map((x) => <tr key={x.key}><th scope="row">{x.name}</th>{SERIES.map(([k]) => <td key={k}>{money(x[k])}</td>)}</tr>)}</tbody>
      </table>
    </BandPart>
  );
}

const Legend = ({ under }: { under?: boolean }) => <span className={s.legend} data-under={under} aria-hidden>{SERIES.map(([k, label]) => <span key={k}><i data-s={k} />{label}</span>)}</span>;

function Row({ label, f, late }: { label: string; f: Figure; late?: boolean }) {
  const inside = <><span>{label}</span><strong>{f.count > 0 && f.sum === 0 ? "No price" : f.count === 0 ? "0" : moneyShort(f.sum)}</strong>{f.unpriced > 0 && f.sum > 0 && <small>{f.unpriced} without a price</small>}</>;
  return <li data-late={(late && f.count > 0) || undefined}>{f.count > 0 ? <Link href={f.href}>{inside}</Link> : <span className={s.none}>{inside}</span>}</li>;
}
