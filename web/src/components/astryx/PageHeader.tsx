import Link from "next/link";
import { ROOMS } from "@/components/layout/nav-items";
import s from "./page.module.css";

/** The room tabs above already say these names in large letters. */
const SAID = new Set(ROOMS.flatMap((r) => r.tabs.map((t) => t.label)));

export type SegLink = { key: string; label: string; href: string };

/** Segmented link control for views and filters (server-safe, URL is the state). */
export function Seg({ items, current, label }: { items: SegLink[]; current: string; label: string }) {
  return (
    <nav className={s.seg} aria-label={label}>
      {items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          aria-current={it.key === current ? "page" : undefined}
          className={`${s.segItem} ${it.key === current ? s.segItemOn : ""}`}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Top of a page. On a list of a room the tab is the visible title, so the h1 is for screen readers only.
 * The one primary button is always at the right end of the first row; views and filters sit under it.
 */
export function PageHeader({
  title, eyebrow, help, views, actions, filters,
}: {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  help?: React.ReactNode;
  /** Usually a <Seg> of views. */
  views?: React.ReactNode;
  /** Primary button (new item etc.). */
  actions?: React.ReactNode;
  /** <Seg> filters, search. */
  filters?: React.ReactNode;
}) {
  const said = typeof title === "string" && SAID.has(title);
  return (
    <header className={s.header}>
      {said ? (
        <>
          <h1 className={s.srOnly}>{title}</h1>
          <div className={s.toolRow}>
            <div className={s.tools}>
              {filters}{views}
              {(eyebrow || help) && <p className={s.help}>{eyebrow}{eyebrow && help && " · "}{help}</p>}
            </div>
            {actions && <div className={s.actions}>{actions}</div>}
          </div>
        </>
      ) : (
        <>
          <div className={s.headRow}>
            <div className={s.headText}>
              {eyebrow && <span className={s.eyebrow}>{eyebrow}</span>}
              <h1 className={s.title}>{title}</h1>
              {help && <p className={s.help}>{help}</p>}
            </div>
            {actions && <div className={s.actions}>{actions}</div>}
          </div>
          {(filters || views) && <div className={s.filters}>{filters}{views}</div>}
        </>
      )}
    </header>
  );
}
