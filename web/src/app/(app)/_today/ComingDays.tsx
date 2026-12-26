import Link from "next/link";
import type { ComingDay, ComingItem } from "@/lib/dashboard/coming";
import { money } from "@/lib/money";
import s from "./coming-days.module.css";

const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" });

/** The next seven days: a line for every agreed hour, and one for the rest of the day, which opens. */
export function ComingDays({ days }: { days: ComingDay[] }) {
  return (
    <ul className={s.days}>
      {days.map((d) => (
        <li key={d.key} className={s.day} data-free={(d.booked.length + d.rest.length === 0) || undefined}>
          <span className={s.date}>{d.label}</span>
          <div className={s.what}>
            {d.booked.length + d.rest.length === 0 && <span className={s.free}>Free</span>}
            {d.booked.map((b) => <Line key={b.key} i={b} hour={time.format(b.at)} />)}
            {d.rest.length === 1 && <Line i={d.rest[0]} />}
            {d.rest.length > 1 && <details className={s.rest}><summary>{d.words}</summary>{d.rest.map((r) => <Line key={r.key} i={r} />)}</details>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Line({ i, hour }: { i: ComingItem; hour?: string }) {
  return (
    <Link href={i.href} className={s.line} title={[i.name, i.what].filter(Boolean).join(", ")}>
      {hour && <time>{hour}</time>}<b>{i.name}</b>{i.what && <span>{i.what}</span>}{i.type === "payment" && i.amount != null && <span className={s.amount}>{money(i.amount)}</span>}
    </Link>
  );
}
