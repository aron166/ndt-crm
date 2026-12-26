"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { LayerProvider } from "@astryxdesign/core/Layer";
import { AfterDone } from "@/components/AfterDone";
import { AstryxProviders } from "./AstryxProviders";
import { BottomBar } from "./BottomBar";
import { Drawer } from "./Drawer";
import { Menu } from "./Menu";
import type { Late } from "./nav-items";
import { SaveFailed } from "./SaveFailed";
import { ShellActionsProvider } from "./ShellActions";
import { CommandPalette } from "@/components/CommandPalette";
import { AccessProvider } from "@/components/access/Access";
import type { Permission } from "@/lib/access/permissions";
import s from "./shell.module.css";

// The modals pull in EntitySearch, Select and two server
// actions (~520 lines + deps). They load after hydration, never on the
// critical path (docs/PERF_2026-09-08_INP.md, Vanda PR #86).
const TaskModal = dynamic(
  () => import("@/app/(app)/tasks/TaskModal").then((m) => m.TaskModal),
  { ssr: false },
);
const CreateLeadDialog = dynamic(
  () => import("@/app/(app)/leads/CreateLeadButton").then((m) => m.CreateLeadDialog),
  { ssr: false },
);

interface AppShellProps {
  children: React.ReactNode;
  /** Who is signed in: a name, or the email. */
  person: string;
  business: string;
  permissions: readonly Permission[];
  /** How much is late on each list (lib/late.ts). */
  late?: Late;
  marketingReviewCount?: number;
}

/** The menu and the place for a page. A page brings its own header (PageHeader) and its sheet (Sheet). */
export function AppShell({
  children, person, business, permissions, late = {}, marketingReviewCount = 0,
}: AppShellProps) {
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  // Mount both closed modals after hydration so the first open paints in one
  // frame instead of waiting on the chunk (a closed base-ui Dialog renders nothing).
  const [modalsMounted, setModalsMounted] = useState(false);
  useEffect(() => setModalsMounted(true), []);

  // Cmd+K / Ctrl+K global shortcut
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setDrawerOpen(false);
        setSearchOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The drawer is a modal: what opens from it would sit behind it, out of reach. Close it first.
  const fromMenu = (open: () => void) => () => { setDrawerOpen(false); open(); };
  const menu = {
    business, person, late, toReview: marketingReviewCount,
    onSearch: fromMenu(() => setSearchOpen(true)), onNewTask: fromMenu(() => setTaskOpen(true)), onNewSale: fromMenu(() => setSaleOpen(true)),
  };
  const actions = useMemo(() => ({ search: () => setSearchOpen(true) }), []);

  return (
    <AccessProvider permissions={permissions}>
    <AstryxProviders>
      {/* Toasts and menus stay clear of the phone bar and of a bar the page fixes above it; Astryx adds the notch space itself. */}
      <LayerProvider inset={{ blockEnd: "calc(var(--bottom-nav-bar, 0px) + var(--page-bar, 0px))" }}>
      <SaveFailed />
      <ShellActionsProvider value={actions}>
        <div className={s.shell}>
          <a href="#main" className={s.skip}>Skip to the page</a>
          <aside className={s.side} aria-label="Menu"><Menu {...menu} /></aside>
          <main id="main" tabIndex={-1} className={s.main}><AfterDone>{children}</AfterDone></main>
          <BottomBar late={late} open={drawerOpen} onMore={() => setDrawerOpen(true)} />
          <Drawer open={drawerOpen} onClose={closeDrawer} {...menu} />
        </div>

        {modalsMounted && (
          <TaskModal open={taskOpen} onClose={() => { setTaskOpen(false); router.refresh(); }} />
        )}
        {modalsMounted && <CreateLeadDialog open={saleOpen} onClose={() => setSaleOpen(false)} />}
        <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      </ShellActionsProvider>
      </LayerProvider>
    </AstryxProviders>
    </AccessProvider>
  );
}
