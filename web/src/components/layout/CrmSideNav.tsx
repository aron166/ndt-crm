"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SideNav, SideNavItem } from "@astryxdesign/core/SideNav";
import { Badge } from "@astryxdesign/core/Badge";
import { LogOut, Moon, MoreHorizontal, Plus, Search, Sun } from "lucide-react";
import { MORE, ROOMS, isOn, placeOf } from "./nav-items";
import { useTheme } from "./AstryxProviders";
import { createClient } from "@/lib/supabase/client";

export function CrmSideNav({
  email, business, late, marketingReview, onSearch, onNewTask, onNewSale,
}: {
  email: string;
  /** The business you are in. */
  business: string;
  late: Record<string, number>;
  marketingReview: number;
  onSearch: () => void;
  onNewTask: () => void;
  onNewSale: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const moreOpen = MORE.some((m) => isOn(pathname, m));

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const here = placeOf(pathname)?.room.key;
  const lateIn = (tabs: { href: string }[]) => {
    const n = tabs.reduce((sum, t) => sum + (late[t.href] ?? 0), 0);
    return n > 0 ? <Badge variant="error" label={`${n} late`} /> : undefined;
  };

  return (
    <SideNav
      header={
        <Link href="/" className="crm-brand">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M3 12c4-8 8 8 12 0s6-8 6 0" /></svg>
          <span><b>Helm CRM</b><span>{business}</span></span>
        </Link>
      }
      topContent={
        <div className="crm-nav-top">
          <button type="button" className="crm-search" onClick={onSearch}>
            <Search size={15} aria-hidden />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          {/* Plain buttons: a menu here would ship its library to every page and sit dead behind the phone drawer. */}
          <div className="crm-new-row">
            <button type="button" className="crm-new" onClick={onNewTask}><Plus size={16} aria-hidden /> Task</button>
            <button type="button" className="crm-new" onClick={onNewSale}><Plus size={16} aria-hidden /> Opportunity</button>
          </div>
        </div>
      }
      footer={
        <div className="crm-foot">
          <span className="crm-nav-email">{email}</span>
          <button type="button" className="crm-icon" data-theme-switch onClick={toggle} aria-label={theme === "dark" ? "Switch to light" : "Switch to dark"} title={theme === "dark" ? "Light" : "Dark"}>
            {theme === "dark" ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
          </button>
          <button type="button" className="crm-icon" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={18} aria-hidden /></button>
        </div>
      }
    >
      {ROOMS.map((r) => (
        <SideNavItem key={r.key} label={r.label} href={r.tabs[0].href} icon={r.icon} isSelected={here === r.key} endContent={lateIn(r.tabs)} />
      ))}
      <SideNavItem
        label="More" icon={MoreHorizontal} collapsible={{ defaultIsCollapsed: !moreOpen }}
        endContent={marketingReview > 0 ? <Badge variant="info" label={String(marketingReview)} /> : undefined}
      >
        {MORE.map((m) => (
          <SideNavItem
            key={m.href} className="crm-sub" label={m.label} href={m.href} icon={m.icon} isSelected={isOn(pathname, m)}
            endContent={m.href === "/marketing" && marketingReview > 0 ? <Badge variant="info" label={String(marketingReview)} /> : undefined}
          />
        ))}
      </SideNavItem>
    </SideNav>
  );
}
