"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { placeOf } from "./nav-items";
import s from "./room-bar.module.css";

/** The lists of the room you are in, same place on every screen. On a list the tabs are the headline; on a detail page they step back. */
export function RoomBar({ late }: { late: Record<string, number> }) {
  const pathname = usePathname();
  const place = placeOf(pathname);
  const bar = useRef<HTMLElement>(null);
  // Four tabs are wider than a phone: bring the current one into sight, sideways only.
  useEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar.current || !on) return;
    const past = on.offsetLeft + on.offsetWidth + 16 - bar.current.clientWidth;
    bar.current.scrollLeft = Math.max(0, Math.min(past, on.offsetLeft - 16)); // never past its own left edge
  }, [pathname]);
  if (!place) return null;
  return (
    <nav ref={bar} data-ink className={`crm-band ${s.bar}`} data-quiet={pathname !== place.tab.href || undefined} aria-label={place.room.label}>
      {place.room.tabs.map((t) => (
        <Link key={t.href} href={t.href} className={s.tab} aria-current={t === place.tab ? "page" : undefined}>
          {t.label}
          {/* PROPOSAL copy */}
          {(late[t.href] ?? 0) > 0 && <span className={s.late} aria-label={`${late[t.href]} késik`}>{late[t.href]}</span>}
        </Link>
      ))}
    </nav>
  );
}
