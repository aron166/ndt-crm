import type { ReactNode } from "react";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import { moneyShort } from "@/lib/money";
import { noPrice, sumText, unpricedText, type JobSum } from "./sums";
import s from "./invoices.module.css";

const jobs = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "job" : "jobs"}`;

/** What we wait for, large, with its late part; smaller beside it what is still to be invoiced and what came in. Each leads to its jobs below. */
export function InvoicesBand({ toCollect, late, toInvoice, paid, issued }: { toCollect: JobSum; late: JobSum; toInvoice: JobSum; paid: JobSum; /** Of the invoices in the list below. */ issued: { count: number; sum: number } | null }) {
  const about = (of: JobSum) => [jobs(of.count), unpricedText(of)].filter(Boolean).join(", ");
  const lateText = noPrice(late) ? jobs(late.count) : `${moneyShort(late.net)}${unpricedText(late) ? ` and ${unpricedText(late)}` : ""}`;
  const small = (title: string, to: string, of: JobSum, none: string, phone = true): ReactNode => (
    <BandPart title={title} phone={phone}>
      <Sum value={sumText(of)} unit={noPrice(of) ? null : "Ft"} size="s" />
      <p className={s.sub}>{of.count > 0 ? <a href={to}>{about(of)}</a> : none}</p>
    </BandPart>
  );
  return (
    <Band label="Money of the jobs" cols={`minmax(0, 1.5fr) repeat(${issued ? 3 : 2}, minmax(0, 1fr))`}>
      <BandPart title="To collect" note="all sums net">
        <Sum value={sumText(toCollect)} unit={noPrice(toCollect) ? null : "Ft"} />
        <p className={s.sub}>{toCollect.count > 0 ? <a href="#to-collect">{late.count > 0 && <><b>{lateText} late</b>, </>}{about(toCollect)}</a> : "Nothing is owed to us"}</p>
      </BandPart>
      {small("To invoice", "#to-invoice", toInvoice, "No finished job waits for an invoice")}
      {small("Paid in the last year", "#paid", paid, "Nothing yet", false)}
      {issued && (
        <BandPart title="Issued invoices" phone={false}>
          <Sum value={moneyShort(issued.sum).replace(" Ft", "")} size="s" />
          <p className={s.sub}><a href="#issued">{issued.count.toLocaleString("en-GB")} {issued.count === 1 ? "invoice" : "invoices"}</a></p>
        </BandPart>
      )}
    </Band>
  );
}
