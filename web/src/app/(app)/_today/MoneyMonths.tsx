import Link from "next/link";
import { BandPart } from "@/components/frame/BandPart";
import { axisOf, inWords, SERIES, short, type Figure, type Money, type Month } from "@/lib/dashboard/money";
import { money, moneyShort } from "@/lib/money";
import s from "./money-months.module.css";

/** What came in and what is still to come, month by month. Drawn with plain boxes: the numbers keep their size at every width. */
export function MoneyMonths({ m }: { m: Money }) {
  const words = inWords(m), allLate = m.overdue.count > 0 && m.overdue.count === m.toCollect.count;
  const outside = [m.undated > 0 && `${moneyShort(m.undated)} has no due date`, m.later > 0 && `${moneyShort(m.later)} is due later`].filter(Boolean).join(", ");
  return (
    <BandPart title={<><span className={s.long}>Money by month, net</span><span className={s.brief} aria-hidden>Money, net</span></>} note={words ? undefined : <Legend />}>
      <div className={s.body} data-words={words ? "" : undefined}>
        <ul className={s.figures} aria-label="To come in">
          {!allLate && m.overdue.count > 0 && <Row label="Overdue" f={m.overdue} late />}
          <Row label="To collect" f={m.toCollect} late={allLate} note={allLate ? "all overdue" : undefined} />
          <Row label="To invoice" f={m.toInvoice} />
        </ul>
        {words ? <p className={s.words}>{words}</p> : <Chart months={m.months} />}
      </div>
      {!words && <Legend under />}
      {outside && <p className={s.outside}>{outside}</p>}
      <table className="sr-only">
        <caption>Money by month, in forints, net</caption>
        <thead><tr><th scope="col">Month</th>{SERIES.map(([k, label]) => <th key={k} scope="col">{label}</th>)}</tr></thead>
        <tbody>{m.months.map((x) => <tr key={x.key}><th scope="row">{x.name}</th>{SERIES.map(([k]) => <td key={k}>{money(x[k])}</td>)}</tr>)}</tbody>
      </table>
    </BandPart>
  );
}

/** Every month on one axis, what was paid and what is due side by side. Only the paid sum is written over its column. */
function Chart({ months }: { months: Month[] }) {
  const last = months.length - 1, ticks = axisOf(Math.max(...months.flatMap((x) => SERIES.map(([k]) => x[k])))), top = ticks.at(-1) || 1, best = Math.max(...months.map((x) => x.paid));
  return (
    <div className={s.chart} data-few={last < 5 || undefined} role="group" aria-label="Money by month, in forints">
      <div className={s.plot}>
        {ticks.map((t) => <span key={t} className={s.tick} style={{ bottom: `${(t / top) * 100}%` }} aria-hidden><b>{t ? short(t) : "0"}</b></span>)}
        {months.map((x, i) => {
          const parts = SERIES.filter(([k]) => x[k] > 0), words = parts.length ? parts.map(([k, label]) => `${label} ${money(x[k])}`) : ["Nothing"];
          return (
            <div key={x.key} className={s.col} data-now={x.now || undefined} data-side={i < 2 ? "start" : i >= last - 1 ? "end" : undefined} tabIndex={0} role="img" aria-label={`${x.name}: ${words.join(", ")}`}>
              <span className={s.bars}>
                {parts.map(([k]) => <i key={k} data-s={k} style={{ height: `${(x[k] / top) * 100}%` }}>{k === "paid" && <b data-minor={(!x.now && x.paid < best) || undefined}>{short(x.paid)}</b>}</i>)}
              </span>
              <span className={s.month}>{x.label.slice(0, 1)}<span>{x.label.slice(1)}</span></span>
              <span className={s.tip} aria-hidden><strong>{x.name}</strong>{parts.length ? parts.map(([k, label]) => <span key={k}><i data-s={k} />{label}<b>{money(x[k])}</b></span>) : <span>Nothing</span>}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const Legend = ({ under }: { under?: boolean }) => <span className={s.legend} data-under={under} aria-hidden>{SERIES.map(([k, label]) => <span key={k}><i data-s={k} />{label}</span>)}</span>;

function Row({ label, f, late, note = f.unpriced > 0 && f.sum > 0 ? `${f.unpriced} without a price` : undefined }: { label: string; f: Figure; late?: boolean; note?: string }) {
  const inside = <><span>{label}</span><strong>{f.count > 0 && f.sum === 0 ? "No price" : f.count === 0 ? "0" : moneyShort(f.sum)}</strong>{note && <small>{note}</small>}</>;
  return <li data-late={(late && f.count > 0) || undefined}>{f.count > 0 ? <Link href={f.href}>{inside}</Link> : <span className={s.none}>{inside}</span>}</li>;
}
