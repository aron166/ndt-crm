"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { Drop } from "@/components/Drop";
import { useUrlFilter } from "@/components/use-url-filter";
import { FilterGroup } from "./FilterGroup";
import { GROUPS, valuesOf, type CompanyFacets } from "./filter-groups";
import s from "./company-filters.module.css";

/** Industry, county, state and the rest behind one button. Nothing changes until Apply. */
export function CompanyFilterBar({ facets }: { facets: CompanyFacets }) {
  const params = useSearchParams();
  const [set] = useUrlFilter();
  const live = () => Object.fromEntries(GROUPS.map((g) => [g.param, new Set(valuesOf(params, g.param))]));
  const [draft, setDraft] = useState<Record<string, Set<string>>>(live);
  const [fa, setFa] = useState(params.get("fa") === "1");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const on = GROUPS.filter((g) => params.get(g.param)).length + (params.get("fa") === "1" ? 1 : 0);

  // It opens on what the address says, with the groups in use unfolded.
  function start() {
    const now = live();
    setDraft(now); setFa(params.get("fa") === "1");
    setOpen(new Set(GROUPS.map((g) => g.param).filter((p) => now[p].size > 0)));
  }
  const flip = (from: ReadonlySet<string>, value: string) => { const next = new Set(from); if (!next.delete(value)) next.add(value); return next; };
  const save = (chosen: Record<string, Set<string>>, withFa: boolean) => set({ ...Object.fromEntries(GROUPS.map((g) => [g.param, [...chosen[g.param]].join(",")])), fa: withFa ? "1" : null });
  const none = !fa && GROUPS.every((g) => draft[g.param].size === 0);

  return (
    <Drop label={on > 0 ? `Filter: ${on}` : "Filter"} on={on > 0} width={320} onOpen={start}>
      {(close) => (
        <>
          {GROUPS.map((g) => (
            <FilterGroup key={g.param} label={g.label} options={facets[g.key]} selected={draft[g.param]} open={open.has(g.param)} onOpen={() => setOpen(flip(open, g.param))}
              onToggle={(value) => setDraft({ ...draft, [g.param]: flip(draft[g.param], value) })} />
          ))}
          <label className={s.fa}>
            <input type="checkbox" className="sr-only" checked={fa} onChange={(e) => setFa(e.target.checked)} />
            <span className={s.box} aria-hidden><Check size={12} strokeWidth={3} /></span>Include companies in liquidation
          </label>
          <div className={s.foot}>
            <button type="button" className="btn sm ghost" disabled={none && on === 0} onClick={() => { save(Object.fromEntries(GROUPS.map((g) => [g.param, new Set<string>()])), false); close(); }}>Clear</button>
            <button type="button" className="btn sm primary" onClick={() => { save(draft, fa); close(); }}>Apply</button>
          </div>
        </>
      )}
    </Drop>
  );
}
