import type { CSSProperties } from "react";
import Link from "next/link";
import type { ComingDay, ComingItem } from "@/lib/dashboard/coming";
import { hourOf } from "./hour";
import s from "./week.module.css";

/** So many stand on a day before the rest folds: a name and a step take two lines each, a long one three. */
const SHOWN = 3;

/** The next seven days, a column each, down to the end of the sheet. On a phone a day is a row. */
export function Week({ days }: { days: ComingDay[] }) {
  // A free day needs only its date: the room goes to the names of the others.
  const cols = days.map((d) => (d.booked.length + d.rest.length === 0 ? "minmax(0, 0.6fr)" : "minmax(0, 1fr)")).join(" ");
  return (
    <ol className={s.week} style={{ "--days": cols } as CSSProperties}>
      {days.map((d) => {
        const [day, date] = d.label.split(" "), items = [...d.booked, ...d.rest], shown = items.slice(0, SHOWN), rest = items.slice(shown.length);
        return (
          <li key={d.key} className={s.day} data-free={items.length === 0 || undefined}>
            <h3 className={s.head}>{day} <b>{date}</b></h3>
            {items.length === 0 && <p className={s.free}>Free</p>}
            {shown.map((i) => <Item key={i.key} i={i} />)}
            {rest.length > 0 && <details className={s.rest}><summary>{rest.length} more</summary>{rest.map((i) => <Item key={i.key} i={i} />)}</details>}
          </li>
        );
      })}
    </ol>
  );
}

function Item({ i }: { i: ComingItem }) {
  return (
    <Link href={i.href} className={s.item} title={[i.name, i.what].filter(Boolean).join(", ")}>
      <b>{i.name}</b>
      <span>{i.booked && <time>{hourOf(i.at)}</time>}{i.what}</span>
    </Link>
  );
}
