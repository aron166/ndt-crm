import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import type { QuoteDTO } from "@/app/actions/quotes";
import { quoteFigures } from "@/lib/quotes/document";
import { quoteStatusMeta } from "@/lib/quotes/status";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import q from "../quotes.module.css";
import { formatDate, formatHUF } from "@/lib/utils";
import { en } from "@/lib/en";

/** An offer built by hand before offers were made on an opportunity. Read only: the same figures as its PDF. */
export function OldQuote({ quote }: { quote: QuoteDTO }) {
  const status = quoteStatusMeta(quote.status);
  const f = quoteFigures(quote);
  const money = (n: number) => (quote.currency === "HUF" ? formatHUF(n) : `${n.toLocaleString("en-GB")} ${quote.currency}`);
  const customer = quote.companyId != null ? `/companies/${quote.companyId}` : quote.personId != null ? `/persons/${quote.personId}` : null;
  const facts: [string, React.ReactNode][] = [
    ["Subject", en(quote.title)],
    ...(quote.companyId != null && quote.personName ? [["Contact", quote.personName] as [string, React.ReactNode]] : []),
    ["Made", formatDate(quote.createdAt)],
    ["Sent", formatDate(quote.sentAt)],
    ["Valid until", formatDate(quote.validUntil)],
    ...(quote.acceptedAt ? [["Accepted", formatDate(quote.acceptedAt)] as [string, React.ReactNode]] : []),
    ...(quote.leadId != null ? [["Opportunity", <Link key="l" href={`/leads/${quote.leadId}`} className={k.link}>Open</Link>] as [string, React.ReactNode]] : []),
  ];
  const totals: [string, number][] = [
    ...(f.discountRow ? [["Subtotal", f.subtotal], [en(f.discountRow.label), f.discountRow.amount]] as [string, number][] : []),
    ["Total net", f.net],
    [`VAT (${f.vatRate}%)`, f.vat],
  ];
  return (
    <div className="max-w-4xl">
      <Link href="/quotes" className={k.back}><ArrowLeft className="size-3.5" /> Back to offers</Link>
      <PageHeader
        title={<><span className={q.mono}>{quote.quoteNumber}</span>{" "}<span className={q.badge} style={{ color: status.color, background: status.bg }}>{status.label}</span></>}
        eyebrow={customer ? <Link href={customer} className={k.link}>{quote.companyName}</Link> : quote.companyName}
        help="An old offer, to read. New offers are made on an opportunity."
        actions={<a href={`/quotes/${quote.id}/pdf`} target="_blank" rel="noopener noreferrer" className={k.btn}><FileText className="size-3.5" /> PDF</a>}
      />

      <section className={k.section}>
        <div>{facts.map(([label, value]) => <div key={label} className={k.kv}><span>{label}</span><span>{value}</span></div>)}</div>
      </section>

      <section className={k.section}>
        <h2 className={k.h2}>Line items</h2>
        {f.rows.length === 0 ? <p className={k.muted}>No line items.</p> : (
          <div className={k.tableWrap}>
            <table className={k.table}>
              <thead><tr><th>Description</th><th className={q.numCell}>Qty</th><th>Unit</th><th className={q.numCell}>Unit price</th><th className={q.numCell}>Amount</th></tr></thead>
              <tbody>
                {f.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{en(r.description)}</td>
                    <td className={q.numCell}>{r.quantity?.toLocaleString("en-GB") ?? ""}</td>
                    <td>{r.unit}</td>
                    <td className={q.numCell}>{r.unitRate == null ? "" : money(r.unitRate)}</td>
                    <td className={q.numCell}>{money(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div>
          {totals.map(([label, n]) => <div key={label} className={k.kv}><span>{label}</span><span className={k.num}>{money(n)}</span></div>)}
          <div className={k.kv}><span>Total gross</span><strong className={k.num}>{money(f.gross)}</strong></div>
        </div>
      </section>

      {quote.notes && (
        <section className={k.section}>
          <h2 className={k.h2}>Note</h2>
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{quote.notes}</p>
        </section>
      )}
    </div>
  );
}
