import Link from "next/link";
import type { QuoteListItem } from "@/app/actions/quotes";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { RankRows } from "@/components/frame/RankRows";
import { Sum } from "@/components/frame/Sum";
import { moneyShort } from "@/lib/money";
import { waitingOffers, waitShare, WAIT_SCALE } from "@/lib/quotes/waiting";
import s from "./offers-band.module.css";

const SHOWN = 3;
const days = (n: number) => (n === 0 ? "today" : `${n} ${n === 1 ? "day" : "days"}`);

/** What is out: how much, and who has had it longest. */
export function OffersBand({ quotes, now }: { quotes: QuoteListItem[]; now: Date }) {
  const { rows, sum } = waitingOffers(quotes, now);
  const oldest = rows[0];
  return (
    <Band label="Offers waiting for an answer" cols="300px minmax(0, 1fr)">
      <BandPart title="Waiting for an answer" note="net">
        <Sum value={moneyShort(sum).replace(" Ft", "")} />
        <p className={s.sub}>{oldest ? `${rows.length} ${rows.length === 1 ? "offer" : "offers"}, the oldest ${oldest.days === 0 ? "from today" : `for ${days(oldest.days)}`}` : "No offer is out"}</p>
      </BandPart>
      <BandPart title={rows.length > SHOWN ? "Longest first" : undefined}>
        {rows.length === 0 ? <p className={s.none}>Offers are made on an opportunity. <Link href="/leads" className="btn-text">Open the pipeline</Link></p> : (
          <RankRows axis={["sent", `${WAIT_SCALE} days`]} rows={rows.slice(0, SHOWN).map((r) => ({
            key: r.id, href: r.leadId != null ? `/leads/${r.leadId}` : `/quotes/${r.id}`, name: r.name, share: waitShare(r.days), late: r.late,
            mid: <>{days(r.days)}{r.late && <span className="sr-only">, past its date</span>}</>, end: r.sum == null ? "no price" : moneyShort(r.sum),
          }))} />
        )}
      </BandPart>
    </Band>
  );
}
