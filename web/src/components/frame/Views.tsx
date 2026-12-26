"use client";

import Link from "next/link";
import { useOpenInSight } from "./useOpenInSight";
import s from "./views.module.css";

export interface View { key: string; label: string; href: string; count?: number }

/** The views of a list as words with their counts. The address is the state. */
export function Views({ items, current, label }: { items: View[]; current: string; /** For a screen reader: what the views are of. */ label: string }) {
  const bar = useOpenInSight(current);
  return (
    <nav ref={bar} className={s.views} aria-label={label}>
      {items.map((v) => (
        <Link key={v.key} href={v.href} scroll={false} className={s.view} aria-current={v.key === current ? "page" : undefined}>
          {v.label}{v.count != null && <>{" "}<span className={s.n}>{v.count.toLocaleString("en-GB")}</span></>}
        </Link>
      ))}
    </nav>
  );
}
