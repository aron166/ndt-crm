"use client";

import { useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { FacetOption } from "./filter-groups";
import s from "./company-filters.module.css";

/** From here on a group gets its own search. */
const LONG = 8;

/** One group of the filter panel, folded until it is needed. What is chosen comes first. */
export function FilterGroup({ label, options, selected, onToggle, open, onOpen }: {
  label: string; options: FacetOption[]; selected: Set<string>; onToggle: (value: string) => void; open: boolean; onOpen: () => void;
}) {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => !q || o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q))
      .sort((a, b) => Number(selected.has(b.value)) - Number(selected.has(a.value)) || a.label.localeCompare(b.label, "hu"));
  }, [options, query, selected]);
  if (options.length === 0) return null;
  const on = options.filter((o) => selected.has(o.value)).length;
  return (
    <div className={s.group}>
      <button type="button" className={s.groupHead} aria-expanded={open} onClick={onOpen}>
        <span>{label}</span>{on > 0 && <span className={s.n}>{on}</span>}<ChevronRight size={16} aria-hidden />
      </button>
      {open && (
        <div className={s.options}>
          {options.length > LONG && <input className="input-ds" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`Search in ${label}`} placeholder="Search" />}
          <div className={s.scroll}>
            {visible.length === 0 && <p className={s.none}>No results</p>}
            {visible.map((o) => (
              <label key={o.value} className={s.option}>
                <input type="checkbox" className="sr-only" checked={selected.has(o.value)} onChange={() => onToggle(o.value)} />
                <span className={s.box} aria-hidden><Check size={12} strokeWidth={3} /></span>
                <span className={s.text}>{o.label}</span>
                {o.hint && <span className={s.hint}>{o.hint}</span>}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
