"use client";

import Link from "next/link";
import { useOpenInSight } from "./useOpenInSight";
import s from "./tabs.module.css";

/** The lists of a room (or the parts of one page) as plain words with a line under the open one. */
export function Tabs({ label, items, current }: { label: string; items: { href: string; label: string }[]; /** The address of the open one. */ current: string }) {
  const bar = useOpenInSight(current);
  return (
    <nav ref={bar} className={s.tabs} aria-label={label}>
      {items.map((t) => <Link key={t.href} href={t.href} className={s.tab} aria-current={t.href === current ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
