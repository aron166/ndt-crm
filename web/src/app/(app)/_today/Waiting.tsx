import Link from "next/link";
import type { WaitingOffer } from "@/lib/dashboard/queries";
import { money } from "@/lib/money";
import s from "./side.module.css";

/** The line is two weeks long. */
const SCALE = 14;

/** Offers the customer has not answered: how long each one waits, as a line and in days. `wide`: under the list of what is due, on its columns. */
export function Waiting({ offers, wide }: { offers: WaitingOffer[]; wide?: boolean }) {
  return (
    <ul className={`${s.list} ${wide ? s.wide : ""}`}>
      {offers.map((o) => (
        <li key={o.id}>
          <Link href={o.href} className={`${s.row} ${s.offer}`} title={o.name}>
            <b>{o.name}</b>
            <span className={s.wait} aria-hidden><i style={{ width: `${Math.min(1, o.days / SCALE) * 100}%` }} /></span>
            <span className={s.days}>{o.days === 0 ? "today" : `${o.days} ${o.days === 1 ? "day" : "days"}`}</span>
            <span className={s.sum}>{o.net != null ? money(o.net) : "No price"}</span>
            {wide && <span className={s.verb} aria-hidden>Open</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
