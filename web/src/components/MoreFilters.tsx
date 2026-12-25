import s from "@/components/astryx/page.module.css";

/** Search stays in sight; every other control of a list waits behind this one button. PROPOSAL copy. */
export function MoreFilters({ active, children }: { active: number; children: React.ReactNode }) {
  return (
    <details className={s.moreFilters}>
      <summary className={s.btn}>Filters{active > 0 ? ` (${active})` : ""}</summary>
      <div className={s.moreFiltersBody}>{children}</div>
    </details>
  );
}
