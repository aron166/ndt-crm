"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import s from "./table.module.css";

/** The pane takes the place of the list where there is no room for both. */
const covers = () => window.matchMedia("(max-width: 1359px)").matches;
/** Escape means something nearer than the pane: a window or a menu that is open, or a field somebody types in. The place of the toasts is always an open popover (manual), it does not count. */
const taken = (e: KeyboardEvent) => e.defaultPrevented || !!(e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")
  || !!document.querySelector('[role="dialog"], [role="menu"], dialog[open], [popover="auto"]:popover-open');

/**
 * The opened opportunity beside the list. It is on the page also while nothing is opened: it remembers where the list stood and gives
 * that place back, and it moves the focus in and out again.
 */
export function Panel({ lead, row, close, children }: { lead: number | null; /** The address its row in the list leads to. */ row: string; close: string; children: React.ReactNode }) {
  const router = useRouter(), box = useRef<HTMLElement>(null), place = useRef(0), opened = useRef<string | null>(null), shut = lead == null;

  useLayoutEffect(() => {
    if (!shut) return;
    if (opened.current) {
      if (covers()) window.scrollTo(0, place.current);
      const back = [...document.querySelectorAll<HTMLElement>("main table a")].find((a) => a.getAttribute("href") === opened.current);
      if (document.activeElement === document.body) back?.focus({ preventScroll: true }); // what had it went with the pane
      opened.current = null;
    }
    const keep = () => { place.current = window.scrollY; };
    keep();
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep); // before the list goes and the window jumps
  }, [shut]);

  useLayoutEffect(() => { if (!shut) opened.current = row; }, [shut, row]);
  useEffect(() => {
    if (lead == null) return;
    if (covers()) window.scrollTo(0, 0);
    box.current?.focus({ preventScroll: true });
  }, [lead]);
  useEffect(() => {
    if (shut) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !taken(e)) router.push(close, { scroll: false }); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shut, close, router]);

  if (shut) return null;
  return <aside key={lead} ref={box} tabIndex={-1} data-pane className={s.pane} aria-label="Selected opportunity">{children}</aside>;
}
