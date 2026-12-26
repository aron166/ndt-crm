"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis } from "lucide-react";
import { DRAWER } from "./Drawer";
import { ROOMS, lateIn, placeOf, type Late } from "./nav-items";
import s from "./bottom-bar.module.css";

const SHOWN = ROOMS.slice(0, 4);

/** Phone and tablet: the rooms of the day under the thumb, the rest one tap further. */
export function BottomBar({ late, open, onMore }: { late: Late; open: boolean; onMore: () => void }) {
  const here = placeOf(usePathname())?.room.key;
  return (
    <nav data-bottom-nav className={s.bar} aria-label="Main menu">
      {SHOWN.map((room) => {
        const { key, label, icon: Icon, tabs } = room, n = lateIn(room, late);
        return (
          <Link key={key} href={tabs[0].href} className={s.item} aria-current={here === key ? "page" : undefined}>
            <Icon size={20} strokeWidth={1.7} aria-hidden />
            {label}
            {n > 0 && <span data-dark className={s.late}>{n > 99 ? "99+" : n}<span className="sr-only"> late</span></span>}
          </Link>
        );
      })}
      <button type="button" className={s.item} aria-haspopup="dialog" aria-expanded={open} aria-controls={DRAWER} data-on={(here != null && !SHOWN.some((r) => r.key === here)) || undefined} onClick={onMore}>
        <Ellipsis size={20} strokeWidth={1.7} aria-hidden />
        More
      </button>
    </nav>
  );
}
