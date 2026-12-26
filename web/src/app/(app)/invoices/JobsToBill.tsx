import { SectionHead } from "@/components/frame/SectionHead";
import { Table, type Col } from "@/components/frame/Table";
import { Due } from "@/components/next-step/Due";
import { shortDate } from "@/lib/short-date";
import type { WorkRow } from "@/lib/work/read";
import s from "./invoices.module.css";

/** The jobs behind one of the sums. The invoice is written, or marked as paid, on the job itself. */
export function JobsToBill({ id, title, head, rows, now, over }: { id: string; title: string; /** Off under another one: the columns line up. */ head?: boolean; rows: WorkRow[]; now: Date; /** Paid: the date is when. */ over?: boolean }) {
  if (rows.length === 0) return null;
  const cols: Col<WorkRow>[] = [
    { key: "owner", label: "Owner", width: 132, drop: 1, cell: (w) => <span className={s.quiet}>{w.owner}</span> },
    { key: "due", label: over ? "Paid" : "Due", width: 148, phone: "state", cell: (w) => (over ? w.endedAt && shortDate(w.endedAt, now) : w.due && <Due at={w.due} now={now} />) },
    { key: "net", label: "Net, Ft", width: 124, num: true, phone: "value", cell: (w) => (w.net == null ? <span className={s.quiet}>no price</span> : Math.round(w.net).toLocaleString("en-GB")) },
  ];
  return (
    <section className={s.group} aria-labelledby={id}>
      <SectionHead id={id} title={title} count={rows.length} />
      <Table label={title} nameLabel="Customer" head={head} rows={rows} cols={cols} rowKey={(w) => w.id} name={(w) => w.customer} about={(w) => w.title} href={(w) => `/work/${w.id}`} />
    </section>
  );
}
