"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Moon, Search, Sun } from "lucide-react";
import { MORE, ROOMS, lateIn, placeOf, type Late, type Room } from "./nav-items";
import { NewMenu } from "./NewMenu";
import { useTheme } from "./AstryxProviders";
import { createClient } from "@/lib/supabase/client";
import s from "./menu.module.css";

export interface MenuProps {
  /** Who is signed in: a name, or the email. */
  person: string;
  /** The business you are in. */
  business: string;
  late: Late;
  /** Content that waits for this person's answer. */
  toReview: number;
  onSearch: () => void;
  onNewTask: () => void;
  onNewSale: () => void;
}

/** The menu, the same one beside the page and in the drawer. Everything in sight, nothing folded. */
export function Menu({ person, business, late, toReview, onSearch, onNewTask, onNewSale }: MenuProps) {
  const here = placeOf(usePathname())?.room.key;
  const router = useRouter();
  const { theme, toggle } = useTheme();

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const item = (room: Room) => {
    const { key, label, icon: Icon, tabs } = room, n = lateIn(room, late);
    return (
      <li key={key}>
        <Link href={tabs[0].href} className={s.item} aria-current={here === key ? "page" : undefined}>
          <Icon size={16} strokeWidth={1.7} aria-hidden />
          <span className={s.label}>{label}</span>
          {n > 0 && <span className={s.late}>{n} late</span>}
          {key === "marketing" && toReview > 0 && <span className={s.count}>{toReview} to review</span>}
        </Link>
      </li>
    );
  };

  return (
    <div data-dark className={s.menu}>
      <Link href="/" className={s.brand}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M3 12c4-8 8 8 12 0s6-8 6 0" /></svg>
        <span><b>Helm CRM</b><span title={business}>{business}</span></span>
      </Link>
      <div className={s.find}>
        <button type="button" className={s.search} onClick={onSearch}><Search size={16} strokeWidth={1.7} aria-hidden /><span>Search</span><kbd>Ctrl K</kbd></button>
        <NewMenu onNewTask={onNewTask} onNewSale={onNewSale} />
      </div>
      <nav className={s.nav} aria-label="Main menu">
        <ul>{ROOMS.map(item)}</ul>
        <ul className={s.rest}>{MORE.map(item)}</ul>
      </nav>
      <div className={s.foot}>
        <span className={s.person} title={person}>{person}</span>
        <button type="button" className={s.icon} data-theme-switch onClick={toggle} aria-label={theme === "dark" ? "Switch to light" : "Switch to dark"} title={theme === "dark" ? "Light" : "Dark"}>
          {theme === "dark" ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
        </button>
        <button type="button" className={s.icon} onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={16} aria-hidden /></button>
      </div>
    </div>
  );
}
