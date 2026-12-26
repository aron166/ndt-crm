"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { inSight, openersNow } from "@/components/ui/opener";

const nameOf = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();

/** Where the focus goes when the form is gone: what opened it, else the button of the same name that stands there now, else the page. */
function back(openers: HTMLElement[]): HTMLElement | null {
  const twin = (el: HTMLElement) => [...document.querySelectorAll<HTMLElement>("button, a[href]")].find((x) => x.tagName === el.tagName && nameOf(x) === nameOf(el) && inSight(x));
  return openers.find(inSight) ?? openers.map(twin).find(Boolean) ?? document.getElementById("main");
}

/** Around a form that opens inside a page: the focus goes into it and back to the button that opened it, and Escape closes it.
 *  Typed words are never lost: with some in it Escape only goes to the button marked `data-close`. */
export function InPage({ label, onClose, busy, keeps, className, children }: {
  label: string;
  onClose: () => void;
  /** A save is on its way: it stays. */
  busy?: boolean;
  /** What is typed here stays on the page when it closes. */
  keeps?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null), typed = useRef(false);
  // Read while it is being rendered: a field with autoFocus takes the focus before an effect runs.
  const [openers] = useState(() => (typeof document === "undefined" ? [] : openersNow()));

  useEffect(() => {
    const el = box.current!, page = location.pathname;
    if (!el.contains(document.activeElement)) el.focus();
    return () => {
      // Still there: React only runs the effect twice in development. Another page, or a focus that went on: not ours any more.
      if (el.isConnected || location.pathname !== page || (document.activeElement && document.activeElement !== document.body)) return;
      back(openers)?.focus();
    };
  }, [openers]);

  function key(e: KeyboardEvent) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    const close = typed.current && !keeps ? box.current!.querySelector<HTMLElement>("[data-close]") : null;
    if (close) close.focus(); else onClose();
  }

  return <div ref={box} role="group" aria-label={label} tabIndex={-1} className={className} style={{ outlineOffset: 4 }} onKeyDown={key} onInput={() => { typed.current = true; }}>{children}</div>;
}
