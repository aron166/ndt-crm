import Link from "next/link";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import { isLate } from "@/lib/due";
import { moneyShort } from "@/lib/money";
import type { WorkRow } from "@/lib/work/read";
import s from "./invoices.module.css";

const jobs = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;
const total = (rows: WorkRow[]) => moneyShort(rows.reduce((n, w) => n + (w.net ?? 0), 0)).replace(" Ft", "");

/** The money that is still to come: not billed yet, and billed but not paid. Net, as the jobs say it. */
export function InvoicesBand({ toInvoice, waiting, paid, issued, now }: { toInvoice: WorkRow[]; waiting: WorkRow[]; paid: WorkRow[]; /** Of the invoices in the list below. */ issued: { count: number; sum: number } | null; now: Date }) {
  const late = waiting.filter((w) => w.due && isLate(w.due, now)).length;
  return (
    <Band label="Money to come" cols={`repeat(${issued ? 4 : 3}, minmax(0, 1fr))`}>
      <BandPart title="To invoice" note="net">
        <Sum value={total(toInvoice)} />
        <p className={s.sub}>{toInvoice.length > 0 ? <Link href="/work?place=done">{jobs(toInvoice.length)} done</Link> : "No finished job waits for an invoice"}</p>
      </BandPart>
      <BandPart title="Waiting for payment" note="net">
        <Sum value={total(waiting)} />
        <p className={s.sub}>{waiting.length > 0 ? <Link href="/work?place=invoiced">{jobs(waiting.length)}{late > 0 && <>, <b>{late} late</b></>}</Link> : "Nothing is owed to us"}</p>
      </BandPart>
      <BandPart title="Paid in the last year" note="net" phone={false}>
        <Sum value={total(paid)} />
        <p className={s.sub}>{jobs(paid.length)}</p>
      </BandPart>
      {issued && (
        <BandPart title="Issued invoices" note="net" phone={false}>
          <Sum value={moneyShort(issued.sum).replace(" Ft", "")} />
          <p className={s.sub}>{issued.count.toLocaleString("en-GB")} {issued.count === 1 ? "invoice" : "invoices"}</p>
        </BandPart>
      )}
    </Band>
  );
}
