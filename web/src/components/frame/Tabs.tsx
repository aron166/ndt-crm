"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import s from "./tabs.module.css";

/** The lists of a room (or the parts of one page) as plain words with a line under the open one. */
export function Tabs({ label, items, current }: { label: string; items: { href: string; label: string }[]; /** The address of the open one. */ current: string }) {
  const bar = useRef<HTMLElement>(null);
  // Five tabs are wider than a phone: bring the open one into sight, sideways only.
  useEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar.current && on) bar.current.scrollLeft = on.offsetLeft - (bar.current.clientWidth - on.offsetWidth) / 2;
  }, [current]);
  return (
    <nav ref={bar} className={s.tabs} aria-label={label}>
      {items.map((t) => <Link key={t.href} href={t.href} className={s.tab} aria-current={t.href === current ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
