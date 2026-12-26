import Link from "next/link";
import { moneyShort } from "@/lib/money";
import { agoText, type LatelyEvent } from "./lately-events";
import s from "./side.module.css";

export function Lately({ events, now }: { events: LatelyEvent[]; now: Date }) {
  return (
    <ul className={s.list}>
      {events.map((e) => (
        <li key={e.key}>
          <Link href={e.href} className={`${s.row} ${s.event}`} title={e.name}>
            <span>{e.word}</span><b>{e.name}</b><span>{agoText(e.days, now)}</span><span className={s.sum}>{e.amount != null && moneyShort(e.amount)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
