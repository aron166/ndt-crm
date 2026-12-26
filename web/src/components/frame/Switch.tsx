import type { ReactNode } from "react";
import Link from "next/link";
import s from "./switch.module.css";

/** Two or three pictures of the same list (list, board): icons with a name. The address is the state. */
export function Switch({ label, items, current }: { label: string; items: { key: string; label: string; href: string; icon: ReactNode }[]; current: string }) {
  return (
    <nav className={s.switch} aria-label={label}>
      {items.map((v) => <Link key={v.key} href={v.href} className={s.item} aria-label={v.label} title={v.label} aria-current={v.key === current ? "page" : undefined}>{v.icon}</Link>)}
    </nav>
  );
}
