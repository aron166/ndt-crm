import type { ReactNode } from "react";
import { Table, type Col } from "@/components/frame/Table";
import { formatDate } from "@/lib/utils";
import type { InvoiceRow } from "./load";
import s from "./invoices.module.css";

const net = (r: InvoiceRow) => (r.net == null ? <span className={s.quiet}>no sum</span> : `${Math.round(r.net).toLocaleString("en-GB")}${r.currency === "HUF" ? "" : ` ${r.currency}`}`);
const cols: Col<InvoiceRow>[] = [
  { key: "number", label: "Invoice number", width: 180, cell: (r) => r.invoiceNumber },
  { key: "issued", label: "Issued", width: 148, cell: (r) => r.issuedDate && formatDate(r.issuedDate) },
  { key: "net", label: "Net, Ft", width: 148, num: true, phone: "value", cell: net },
];

export function InvoiceTable({ rows, empty }: { rows: InvoiceRow[]; empty: ReactNode }) {
  return <Table label="Invoices" nameLabel="Customer" rows={rows} cols={cols} rowKey={(r) => r.id} name={(r) => r.name} href={(r) => (r.company ? `/companies/${r.company.id}` : null)} empty={empty}
    phone={(r) => [r.issuedDate && formatDate(r.issuedDate), r.invoiceNumber].filter(Boolean).join(", ")} />;
}
