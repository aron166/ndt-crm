"use client";
// Hungarian copy is PROPOSAL until Áron approves.

import { usePathname, useRouter } from "next/navigation";
import { SideNav, SideNavHeading, SideNavItem } from "@astryxdesign/core/SideNav";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Avatar } from "@astryxdesign/core/Avatar";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Kbd } from "@astryxdesign/core/Kbd";
import { MoreHorizontal, Search, Plus, LogOut } from "lucide-react";
import { DAILY, MORE, isOn } from "./nav-items";
import { createClient } from "@/lib/supabase/client";

type Counts = { overdueTasks: number; overdueLeads: number; marketingReview: number };

export function CrmSideNav({
  email, counts, onSearch, onNewTask, onNewDeal,
}: {
  email: string;
  counts: Counts;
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

  const late = (href: string) => {
    if (href === "/leads" && counts.overdueLeads > 0) return <Badge variant="error" label={`${counts.overdueLeads} késik`} />;
    if (href === "/tasks" && counts.overdueTasks > 0) return <Badge variant="warning" label={`${counts.overdueTasks} lejárt`} />;
    return undefined;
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
          <HStack gap={2}>
            <Button label="Feladat" aria-label="Új feladat" size="sm" variant="primary" icon={<Plus size={14} />} onClick={onNewTask} />
            <Button label="Munka" aria-label="Új munka" size="sm" icon={<Plus size={14} />} onClick={onNewDeal} />
          </HStack>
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
      {DAILY.map((d) => (
        <SideNavItem key={d.href} label={d.label} href={d.href} icon={d.icon} isSelected={isOn(pathname, d)} endContent={late(d.href)} />
      ))}
      <SideNavItem
        label="Továbbiak" icon={MoreHorizontal} collapsible={{ defaultIsCollapsed: !moreOpen }}
        endContent={counts.marketingReview > 0 ? <Badge variant="info" label={String(counts.marketingReview)} /> : undefined}
      >
        {MORE.map((m) => (
          <SideNavItem
            key={m.href} label={m.label} href={m.href} icon={m.icon} isSelected={isOn(pathname, m)}
            endContent={m.href === "/marketing" && counts.marketingReview > 0 ? <Badge variant="info" label={String(counts.marketingReview)} /> : undefined}
          />
        ))}
      </SideNavItem>
    </SideNav>
  );
}
