"use client";

import { useState } from "react";
import Link from "next/link";
import type { QuoteListItem } from "@/app/actions/quotes";
import { QUOTE_STATUS_META } from "@/lib/quotes/status";
import { NewQuoteDialog } from "./NewQuoteDialog";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import q from "./quotes.module.css";
import { formatHUF, formatDate } from "@/lib/utils";

function StatusBadge({ status }: { status: string }) {
  // The database also holds states without a label ("sending"): show those plainly, never crash the list.
  const m = QUOTE_STATUS_META[status as keyof typeof QUOTE_STATUS_META] ?? { ...QUOTE_STATUS_META.draft, label: status === "sending" ? "Küldés alatt" : status }; // PROPOSAL copy
  return (
    <span className={q.badge} style={{ color: m.color, background: m.bg }}>
      {m.label}
    </span>
  );
}

const FILTERS = [
  { key: "all", label: "Mind" },
  { key: "draft", label: "Piszkozat" },
  { key: "sent", label: "Elküldve" },
  { key: "accepted", label: "Elfogadva" },
] as const;

export function QuotesClient({ quotes }: { quotes: QuoteListItem[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");

  const shown = filter === "all" ? quotes : quotes.filter((q) => q.status === filter);

  const filters = (
    <div className={k.seg} aria-label="Állapot"> {/* PROPOSAL copy */}
      {FILTERS.map((f) => (
        <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}
          className={`${k.segItem} ${q.tab} ${filter === f.key ? k.segItemOn : ""}`}>
          {f.label}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Ajánlatok"
        eyebrow={`${quotes.length} ajánlat, bruttó árakkal`} // PROPOSAL copy
        actions={<NewQuoteDialog />}
        filters={filters}
      />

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
