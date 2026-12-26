"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import s from "./drop.module.css";

/** A quiet button of a filter row and the small panel under it. Escape, or a click beside it, closes the panel. */
export function Drop({ label, on, width = 264, onOpen, onClose, children }: {
  label: ReactNode;
  /** Something in it is in use. */
  on?: boolean;
  width?: number;
  onOpen?: () => void;
  onClose?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId(), root = useRef<HTMLDivElement>(null), pop = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); onClose?.(); };
  const shut = useRef(close);
  useEffect(() => { shut.current = close; });
  // It opens under the start of its button, moves left where the window ends sooner, and ends over the bar of a phone.
  useLayoutEffect(() => {
    if (!open || !pop.current) return;
    const at = pop.current.getBoundingClientRect(), bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bottom-nav-bar")) || 0;
    pop.current.style.maxHeight = `${Math.min(560, Math.max(260, window.innerHeight - bar - at.top - 12))}px`;
    const over = at.right - (document.documentElement.clientWidth - 16);
    if (over > 0) pop.current.style.marginInlineStart = `${-over}px`;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) shut.current(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { shut.current(); root.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={root} className={s.root}>
      <button type="button" className={s.button} data-on={on || undefined} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { if (open) close(); else { onOpen?.(); setOpen(true); } }}>
        <span className={s.label}>{label}</span><ChevronDown size={14} aria-hidden />
      </button>
      {open && <div ref={pop} id={id} className={s.pop} style={{ width }}>{children(close)}</div>}
    </div>
  );
}
