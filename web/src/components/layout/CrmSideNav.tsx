"use client";
// Hungarian copy is PROPOSAL until Áron approves.

import { usePathname, useRouter } from "next/navigation";
import { SideNav, SideNavHeading, SideNavItem } from "@astryxdesign/core/SideNav";
import { Badge } from "@astryxdesign/core/Badge";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Avatar } from "@astryxdesign/core/Avatar";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Kbd } from "@astryxdesign/core/Kbd";
import { MoreHorizontal, Search, Plus, LogOut } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MORE, ROOMS, isOn, placeOf } from "./nav-items";
import { createClient } from "@/lib/supabase/client";

export function CrmSideNav({
  email, late, marketingReview, onSearch, onNewTask, onNewDeal,
}: {
  email: string;
  late: Record<string, number>;
  marketingReview: number;
  onSearch: () => void;
  onNewTask: () => void;
  onNewDeal: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const moreOpen = MORE.some((m) => isOn(pathname, m));

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const here = placeOf(pathname)?.room.key;
  const lateIn = (tabs: { href: string }[]) => {
    const n = tabs.reduce((sum, t) => sum + (late[t.href] ?? 0), 0);
    return n > 0 ? <Badge variant="error" label={`${n} késik`} /> : undefined; // PROPOSAL copy
  };

  return (
    <SideNav
      header={<SideNavHeading heading="Helm CRM" subheading="Controllabor" />}
      topContent={
        <div className="crm-nav-top">
          <button type="button" className="crm-search" onClick={onSearch}>
            <Search size={15} aria-hidden />
            <span>Keresés</span>
            <Kbd keys="mod+k" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger className="crm-new"><Plus size={16} aria-hidden /> Új</DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-auto min-w-44">
              {/* PROPOSAL copy */}
              <DropdownMenuItem onClick={onNewTask}>Új feladat</DropdownMenuItem>
              <DropdownMenuItem onClick={onNewDeal}>Új munka</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      }
      footer={
        <HStack gap={2} vAlign="center" padding={2}>
          <Avatar name={email} size="sm" tooltip={false} />
          <span className="crm-nav-email"><Text size="sm" color="secondary">{email}</Text></span>
          <IconButton label="Kijelentkezés" tooltip="Kijelentkezés" variant="ghost" size="sm" icon={<LogOut size={15} />} onClick={signOut} />
        </HStack>
      }
    >
      {ROOMS.map((r) => (
        <SideNavItem key={r.key} label={r.label} href={r.tabs[0].href} icon={r.icon} isSelected={here === r.key} endContent={lateIn(r.tabs)} />
      ))}
      <SideNavItem
        label="Továbbiak" icon={MoreHorizontal} collapsible={{ defaultIsCollapsed: !moreOpen }}
        endContent={marketingReview > 0 ? <Badge variant="info" label={String(marketingReview)} /> : undefined}
      >
        {MORE.map((m) => (
          <SideNavItem
            key={m.href} label={m.label} href={m.href} icon={m.icon} isSelected={isOn(pathname, m)}
            endContent={m.href === "/marketing" && marketingReview > 0 ? <Badge variant="info" label={String(marketingReview)} /> : undefined}
          />
        ))}
      </SideNavItem>
    </SideNav>
  );
}
