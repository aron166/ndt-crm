import Link from "next/link";
import { X } from "lucide-react";
import { without, type ActiveChip } from "./filter-groups";
import s from "./company-filters.module.css";

/** The filters that are on, each a link that takes it off. */
export function CompanyActiveFilters({ chips, query }: { chips: ActiveChip[]; query: string }) {
  if (chips.length === 0) return null;
  return (
    <div className={s.chips} role="group" aria-label="Filters that are on">
      {chips.map((c) => (
        <Link key={`${c.param} ${c.value}`} href={`/companies?${without(query, c)}`} scroll={false} className={s.chip} aria-label={`Take off: ${c.label}`}>{c.label}<X size={14} aria-hidden /></Link>
      ))}
      <Link href="/companies" scroll={false} className="btn-text">Clear all</Link>
    </div>
  );
}
