"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DAILY, isOn } from "./nav-items";
import s from "./bottom-nav.module.css";

/** Phone and tablet: the five daily screens under the thumb. Everything else stays in the drawer. */
export function BottomNav({ overdueLeads, overdueTasks }: { overdueLeads: number; overdueTasks: number }) {
  const pathname = usePathname();
  const late: Record<string, number> = { "/leads": overdueLeads, "/tasks": overdueTasks };
  return (
    <nav data-bottom-nav className={s.bar} aria-label="Fő menü">
      {DAILY.map((item) => {
        const { href, label, icon: Icon } = item;
        const n = late[href] ?? 0;
        return (
          <Link key={href} href={href} className={s.item} aria-current={isOn(pathname, item) ? "page" : undefined}>
            <span className={s.icon}>
              <Icon size={21} aria-hidden />
              {/* PROPOSAL copy */}
              {n > 0 && <span className={s.badge} aria-label={`${n} késik`}>{n > 99 ? "99+" : n}</span>}
            </span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
