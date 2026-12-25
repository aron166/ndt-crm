"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { AppShell as AxAppShell } from "@astryxdesign/core/AppShell";
import { AstryxProviders } from "./AstryxProviders";
import { CrmSideNav } from "./CrmSideNav";
import { LayerProvider } from "@astryxdesign/core/Layer";
import { BottomNav } from "./BottomNav";
import { RoomBar } from "./RoomBar";
import nav from "./bottom-nav.module.css";
import { CommandPalette } from "@/components/CommandPalette";
import { AccessProvider } from "@/components/access/Access";
import type { Permission } from "@/lib/access/permissions";

// The modals pull in EntitySearch, Select, the costing lib and two server
// actions (~520 lines + deps). They load after hydration, never on the
// critical path (docs/PERF_2026-09-08_INP.md, Vanda PR #86).
const TaskModal = dynamic(
  () => import("@/app/(app)/tasks/TaskModal").then((m) => m.TaskModal),
  { ssr: false },
);
const DealModal = dynamic(
  () => import("@/app/(app)/deals/DealModal").then((m) => m.DealModal),
  { ssr: false },
);

interface PipelineStub {
  id: number;
  name: string;
  stages: { id: number; name: string; color: string; isTerminalWon: boolean; isTerminalLost: boolean; probability: number; position: number }[];
  customFields: { id: number; key: string; label: string; type: string; required: boolean; options: unknown }[];
}

interface AppShellProps {
  children: React.ReactNode;
  email: string;
  business: string;
  permissions: readonly Permission[];
  overdueCount?: number;
  overdueLeadCount?: number;
  marketingReviewCount?: number;
  defaultPipeline?: PipelineStub | null;
}

export function AppShell({
  children, email, business, permissions, overdueCount = 0, overdueLeadCount = 0, marketingReviewCount = 0, defaultPipeline,
}: AppShellProps) {
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [dealOpen, setDealOpen] = useState(false);
  // Mount both closed modals after hydration so the first open paints in one
  // frame instead of waiting on the chunk (a closed base-ui Dialog renders nothing).
  const [modalsMounted, setModalsMounted] = useState(false);
  useEffect(() => setModalsMounted(true), []);

  // Cmd+K / Ctrl+K global shortcut
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const [drawerOpen, setDrawerOpen] = useState(false);
  // The phone drawer is a modal: what opens from it would sit behind it, out of reach. Close it first.
  const fromMenu = (open: () => void) => () => { setDrawerOpen(false); open(); };

  const late = { "/leads": overdueLeadCount, "/tasks": overdueCount };

  return (
    <AccessProvider permissions={permissions}>
    <AstryxProviders>
      {/* Toasts and menus stay clear of the phone bar; Astryx adds the notch space itself. */}
      <LayerProvider inset={{ blockEnd: "var(--bottom-nav-bar, 0px)" }}>
      <AxAppShell
        height="fill"
        className={nav.shell}
        variant="section"
        // Drawer below lg (1024): the 260px nav beside old full-width screens cut them off on laptops with zoom.
        mobileNav={{ breakpoint: "lg", isOpen: drawerOpen, onOpenChange: setDrawerOpen }}
        sideNav={
          <CrmSideNav
            business={business}
            email={email}
            late={late}
            marketingReview={marketingReviewCount}
            onSearch={fromMenu(() => setSearchOpen(true))}
            onNewTask={fromMenu(() => setTaskOpen(true))}
            onNewDeal={fromMenu(() => (defaultPipeline ? setDealOpen(true) : router.push("/deals/setup")))}
          />
        }
      >
        <div className="crm-page pb-4 md:pb-6">
          <RoomBar late={late} />
          {children}
        </div>
      </AxAppShell>
      <BottomNav late={late} onSearch={() => setSearchOpen(true)} />

      {modalsMounted && (
        <TaskModal open={taskOpen} onClose={() => { setTaskOpen(false); router.refresh(); }} />
      )}
      {modalsMounted && defaultPipeline && (
        <DealModal open={dealOpen} onClose={() => { setDealOpen(false); router.refresh(); }} pipeline={defaultPipeline} />
      )}
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      </LayerProvider>
    </AstryxProviders>
    </AccessProvider>
  );
}
