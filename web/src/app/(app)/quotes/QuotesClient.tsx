import Link from "next/link";
import type { QuoteListItem } from "@/app/actions/quotes";
import { quoteStatusMeta } from "@/lib/quotes/status";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { SaleLine } from "@/components/sale-line/SaleLine";
import k from "@/components/astryx/page.module.css";
import q from "./quotes.module.css";
import { formatHUF, formatDate } from "@/lib/utils";

function StatusBadge({ status }: { status: string }) {
  const m = quoteStatusMeta(status);
  return (
    <span className={q.badge} style={{ color: m.color, background: m.bg }}>
      {m.label}
    </span>
  );
}

const LINE = ["draft", "sent", "accepted"] as const;

/** The money still on paper: written, out, accepted. A station filters the list, a second tap clears it. */
export function QuotesClient({ quotes, status }: { quotes: QuoteListItem[]; status?: string }) {
  const filter = LINE.find((x) => x === status) ?? null;
  const shown = filter ? quotes.filter((x) => x.status === filter) : quotes;
  const stations = LINE.map((key) => {
    const at = quotes.filter((x) => x.status === key);
    // Only forints add up; an offer in another currency is counted, not summed.
    const sum = at.reduce((n, x) => n + (x.currency === "HUF" ? x.grossAmount : 0), 0);
    return {
      key, label: quoteStatusMeta(key).label, value: sum > 0 ? formatHUF(sum) : at.length > 0 ? "No price" : "0", note: `${at.length} ${at.length === 1 ? "offer" : "offers"}`,
      empty: at.length === 0, href: key === filter ? "/quotes" : `/quotes?status=${key}`,
    };
  });

  return (
    <>
      <PageHeader at="/quotes" facts="Gross prices" />
      <Sheet pad>
      {quotes.length > 0 && <SaleLine label="Offer states" current={filter} stations={stations} />}

      {shown.length === 0 ? (
        <div className={k.empty}>
          {quotes.length === 0 ? <span>No offers yet. Offers are made on an opportunity. <Link href="/leads" className={k.link}>Open the pipeline</Link></span> : "No offers in this state."}
        </div>
      ) : (
        <ul className={q.list}>
          {shown.map((qt) => (
            <li key={qt.id}>
              <Link href={qt.leadId != null ? `/leads/${qt.leadId}` : `/quotes/${qt.id}`} className={q.row}>
                <span className={q.main}>
                  <span className={q.company}>{qt.companyName}</span>
                  <span className={q.what}>{qt.title}</span>
                  <span className={k.muted}>{qt.quoteNumber}</span>
                </span>
                <span className={q.side}>
                  <strong className={q.amount}>{qt.grossAmount > 0 ? formatHUF(qt.grossAmount) : "No price"}</strong>
                  <StatusBadge status={qt.status} />
                  <span className={k.muted}>{formatDate(qt.lastAt)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      </Sheet>
    </>
  );
}
