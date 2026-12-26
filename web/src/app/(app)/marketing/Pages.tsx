import Link from "next/link";
import s from "./content.module.css";

/** The foot of a list that only knows whether there is more. */
export function Pages({ page, hasMore, href }: { page: number; hasMore: boolean; href: (page: number) => string }) {
  if (page <= 1 && !hasMore) return null;
  return (
    <nav className={s.pages} aria-label="Pages">
      <span>Page {page}</span>
      {page > 1 && <Link href={href(page - 1)} className="btn sm">Previous</Link>}
      {hasMore && <Link href={href(page + 1)} className="btn sm">Next</Link>}
    </nav>
  );
}
