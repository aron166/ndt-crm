import Link from "next/link";
import type { QuoteListItem } from "@/app/actions/quotes";
import { quoteStatusMeta } from "@/lib/quotes/status";
import { NewQuoteDialog } from "./NewQuoteDialog";
import { PageHeader } from "@/components/astryx/PageHeader";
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
      key, label: quoteStatusMeta(key).label, value: sum > 0 ? formatHUF(sum) : at.length > 0 ? "Nincs ár" : "0", note: `${at.length} ajánlat`, // PROPOSAL copy
      empty: at.length === 0, href: key === filter ? "/quotes" : `/quotes?status=${key}`,
    };
  });

  return (
    <div>
      <PageHeader
        tab
        title="Ajánlatok"
        help="Bruttó árak." // PROPOSAL copy
        actions={<NewQuoteDialog />}
      />

      {quotes.length > 0 && <SaleLine label="Ajánlatok állapota" current={filter} stations={stations} />} {/* PROPOSAL copy */}

      {shown.length === 0 ? (
        <div className={k.empty}>
          {/* PROPOSAL copy */}
          {quotes.length === 0 ? "Még nincs ajánlat. A leggyorsabb a lead lapjáról: „Ajánlat készítése”." : "Nincs ilyen állapotú ajánlat."}
        </div>
      ) : (
        <ul className={q.list}>
          {shown.map((qt) => (
            <li key={qt.id}>
              <Link href={`/quotes/${qt.id}`} className={q.row}>
                <span className={q.main}>
                  <span className={q.company}>{qt.companyName}</span>
                  <span className={q.what}>{qt.title}</span>
                  <span className={k.muted}>{qt.quoteNumber}</span>
                </span>
                <span className={q.side}>
                  <strong className={q.amount}>{qt.grossAmount > 0 ? formatHUF(qt.grossAmount) : "Nincs ár"}</strong> {/* PROPOSAL copy */}
                  <StatusBadge status={qt.status} />
                  <span className={k.muted}>{formatDate(qt.lastAt)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
