"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { ROOMS, placeOf } from "./nav-items";
import s from "./bottom-nav.module.css";

/** Phone and tablet: the three rooms and search under the thumb. Everything else stays in the drawer. */
export function BottomNav({ late, onSearch }: { late: Record<string, number>; onSearch: () => void }) {
  const here = placeOf(usePathname())?.room.key;
  return (
    <nav data-bottom-nav className={s.bar} aria-label="Fő menü">
      {ROOMS.map(({ key, label, icon: Icon, tabs }) => {
        const n = tabs.reduce((sum, t) => sum + (late[t.href] ?? 0), 0);
        return (
          <Link key={key} href={tabs[0].href} className={s.item} aria-current={here === key ? "page" : undefined}>
            <span className={s.icon}>
              <Icon size={22} aria-hidden />
              {/* PROPOSAL copy */}
              {n > 0 && <span className={s.badge} aria-label={`${n} késik`}>{n > 99 ? "99+" : n}</span>}
            </span>
            {label}
          </Link>
        );
      })}
      <button type="button" className={s.item} onClick={onSearch}>
        <span className={s.icon}><Search size={22} aria-hidden /></span>
        Keresés
      </button>
    </nav>
  );
}
