"use client";

import { useId, useState, type ReactNode } from "react";
import { ListFilter } from "lucide-react";
import s from "./filter-row.module.css";

/** The selects of a filter row: in the row where there is room, behind one button on a phone. */
export function FilterBox({ active, children }: { active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" className={`btn sm icon ${s.open}`} aria-expanded={open} aria-controls={id} aria-label={active > 0 ? `Filters, ${active} on` : "Filters"} data-active={active > 0 || undefined} onClick={() => setOpen(!open)}>
        <ListFilter size={18} aria-hidden />
      </button>
      <div id={id} className={s.filters} data-open={open || undefined}>{children}</div>
    </>
  );
}
