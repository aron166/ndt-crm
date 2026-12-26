import Link from "next/link";
import { money } from "@/lib/money";
import { waitShare, type WaitingOffer } from "@/lib/quotes/waiting";
import { offerHref } from "./lately-events";
import s from "./side.module.css";

/** Offers the customer has not answered: how long each one waits, as a line of two weeks and in days. */
export function Waiting({ offers }: { offers: WaitingOffer[] }) {
  return (
    <ul className={s.list}>
      {offers.map((o) => (
        <li key={o.id}>
          <Link href={offerHref(o)} className={`${s.row} ${s.offer}`} title={o.name}>
            <b>{o.name}</b>
            <span className={s.wait} aria-hidden><i style={{ width: `${waitShare(o.days) * 100}%` }} /></span>
            <span className={s.days}>{o.days === 0 ? "today" : `${o.days} ${o.days === 1 ? "day" : "days"}`}</span>
            <span className={s.sum}>{o.sum != null ? money(o.sum) : "No price"}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
