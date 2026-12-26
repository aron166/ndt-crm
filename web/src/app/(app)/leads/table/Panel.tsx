"use client";

import { useEffect } from "react";
import s from "./table.module.css";

/** The opened opportunity. Under 1360 px it takes the place of the list, so it starts at its top, not where the list was scrolled to. */
export function Panel({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (window.matchMedia("(max-width: 1359px)").matches) window.scrollTo(0, 0);
  }, []);
  return <aside data-pane className={s.pane} aria-label="Selected opportunity">{children}</aside>;
}
