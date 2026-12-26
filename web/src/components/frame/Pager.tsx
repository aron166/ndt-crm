import Link from "next/link";
import s from "./pager.module.css";

/** The foot of a long list: which rows these are, and the way to the others. */
export function Pager({ page, size, total, href }: { page: number; size: number; total: number; href: (page: number) => string }) {
  const last = Math.max(1, Math.ceil(total / size));
  if (last === 1) return null;
  const n = (x: number) => x.toLocaleString("en-GB");
  return (
    <nav className={s.pager} aria-label="Pages">
      <span>{page > last ? `Page ${page} is empty` : `${n((page - 1) * size + 1)} to ${n(Math.min(page * size, total))} of ${n(total)}`}</span>
      {page > 1 && <Link href={href(Math.min(page - 1, last))} className="btn sm">Previous</Link>}
      {page < last && <Link href={href(page + 1)} className="btn sm">Next</Link>}
    </nav>
  );
}
