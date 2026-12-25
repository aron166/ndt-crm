"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { tableHref, type TableQuery } from "./rows";
import s from "./table.module.css";

/** Search and the two pickers. The address is the state; typing waits a moment before it asks the server. */
export function LeadFilters({ query, sources, users, children }: {
  query: TableQuery; sources: string[]; users: { id: number; name: string }[]; children: React.ReactNode;
}) {
  const router = useRouter();
  const [q, setQ] = useState(query.q);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (change: Partial<TableQuery>) => start(() => router.replace(tableHref({ ...query, q }, change), { scroll: false }));
  return (
    <div className={s.filters} data-pending={pending || undefined}>
      <label className={s.search}>
        <Search size={16} aria-hidden />
        <input
          type="search" data-bare value={q} aria-label="Search the opportunities" placeholder="Name, company, town, phone"
          onChange={(e) => { const v = e.target.value; setQ(v); clearTimeout(timer.current); timer.current = setTimeout(() => go({ q: v.trim() }), 250); }}
        />
      </label>
      <select className={s.pick} aria-label="Source" value={query.source ?? ""} onChange={(e) => go({ source: e.target.value || null })}>
        <option value="">Source</option>
        {sources.map((x) => <option key={x}>{x}</option>)}
      </select>
      <select className={s.pick} aria-label="Owner" value={query.owner ?? ""} onChange={(e) => go({ owner: e.target.value || null })}>
        <option value="">Owner</option>
        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        <option value="none">No owner</option>
      </select>
      {children}
    </div>
  );
}
