"use client";

import { useEffect, useRef } from "react";
import s from "./table.module.css";

/** The opened lead. On a phone it takes the place of the list, so it starts at its top, not where the list was scrolled to. */
export function Panel({ children }: { children: React.ReactNode }) {
  const el = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 1023px)").matches) el.current?.scrollIntoView({ block: "start" });
  }, []);
  return <aside data-pane ref={el} className={s.panel} aria-label="Kiválasztott lead">{children}</aside>; // PROPOSAL copy
}
