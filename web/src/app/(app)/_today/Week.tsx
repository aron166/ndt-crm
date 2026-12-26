import Link from "next/link";
import type { ComingDay, ComingItem } from "@/lib/dashboard/coming";
import { hourOf } from "./hour";
import s from "./week.module.css";

/** So many stand on a day before the rest folds. */
const SHOWN = 4;

/** The next seven days, a column each, down to the end of the sheet. On a phone a day is a row. */
export function Week({ days }: { days: ComingDay[] }) {
  return (
    <ol className={s.week}>
      {days.map((d) => {
        const [day, date] = d.label.split(" "), items = [...d.booked, ...d.rest], shown = items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN), rest = items.slice(shown.length);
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
