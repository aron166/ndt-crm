import type { ReactNode } from "react";
import { SectionHead } from "@/components/frame/SectionHead";
import { Table, type Col } from "@/components/frame/Table";
import { Due } from "@/components/next-step/Due";
import { en } from "@/lib/en";
import { shortDate } from "@/lib/short-date";
import type { WorkRow } from "@/lib/work/read";
import s from "./invoices.module.css";

/** What the date of a group is: the payment day, the day to send the invoice, the day it was paid. */
type Group = "to-collect" | "to-invoice" | "paid";
const TITLE: Record<Group, string> = { "to-collect": "To collect", "to-invoice": "To invoice", paid: "Paid in the last year" };

function When({ w, group, now }: { w: WorkRow; group: Group; now: Date }) {
  if (group === "paid") return w.paidAt && shortDate(w.paidAt, now);
  const at = group === "to-collect" ? w.paymentDue : w.due;
  return at ? <Due at={at} now={now} /> : <span className={s.quiet}>no date</span>;
}

/** The jobs behind one of the sums. The invoice is written, or marked as paid, on the job itself. */
export function JobsToBill({ group, head, rows, count = rows.length, now, foot }: { group: Group; /** Off under another one with the same columns. */ head?: boolean; rows: WorkRow[]; /** Over all pages. */ count?: number; now: Date; foot?: ReactNode }) {
  if (rows.length === 0) return null;
  const cols: Col<WorkRow>[] = [
    { key: "job", label: "Job", width: 260, cell: (w) => <span title={w.title}>{en(w.title)}</span> },
    { key: "number", label: "Invoice", width: 136, drop: 1, cell: (w) => <span className={s.quiet}>{w.invoiceNumber}</span> },
    { key: "owner", label: "Owner", width: 108, drop: 2, cell: (w) => <span className={s.quiet}>{w.owner}</span> },
    { key: "due", label: group === "paid" ? "Paid" : "Due", width: 128, phone: "state", cell: (w) => <When w={w} group={group} now={now} /> },
    { key: "net", label: "Net, Ft", width: 116, num: true, phone: "value", cell: (w) => (w.net == null ? <span className={s.quiet}>no price</span> : Math.round(w.net).toLocaleString("en-GB")) },
  ];
  return (
    <section className={s.group} aria-labelledby={group}>
      <SectionHead id={group} title={TITLE[group]} count={count} />
      <Table label={TITLE[group]} nameLabel="Customer" head={head} rows={rows} cols={cols} rowKey={(w) => w.id} name={(w) => w.customer} phone={(w) => en(w.title)} href={(w) => `/work/${w.id}`} />
      {foot}
    </section>
  );
}
