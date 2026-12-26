"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AskedAddress, onLinkPressed } from "@/components/asked-address";
import { FilterRow } from "@/components/frame/FilterRow";
import { Pick } from "@/components/frame/Pick";
import { SearchField } from "@/components/frame/SearchField";
import type { View } from "@/components/frame/Views";

export interface AddressPick {
  /** Its name in the address. */
  key: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  /** What is chosen without a word in the address. Default: the empty option, which carries the name of the select. */
  rest?: string;
}

/** The row over a list whose address is the only state: its views, the search and the selects. Typing waits a moment before it asks the server. */
export function AddressFilters({ path, params, views, current, search, picks, children, end }: {
  path: string;
  /** The address as it stands; what is changed here is written over it. */
  params: Record<string, string>;
  views: View[];
  current: string;
  /** The name of the search field. Without one there is no search. */
  search?: string;
  picks: AddressPick[];
  /** More small controls after the selects. */
  children?: ReactNode;
  end?: ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // The address may lose its word elsewhere ("Clear the filters", a saved view): the field follows, but never under somebody who types.
  const field = useRef<HTMLInputElement>(null), asked = params.q ?? "";
  useEffect(() => { if (field.current && field.current !== document.activeElement) field.current.value = asked; }, [asked]);
  const [address] = useState(() => new AskedAddress()), live = new URLSearchParams(params).toString();
  useEffect(() => { address.arrived(path, live); }, [address, path, live]);
  useEffect(() => onLinkPressed(() => {
    if (address.waiting && field.current) field.current.value = asked;
    address.forget();
  }), [address, asked]);
  function go(change: Record<string, string>) {
    clearTimeout(timer.current);
    const query = address.next({ q: field.current?.value.trim() ?? asked, ...change });
    start(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
  }
  return (
    <div aria-busy={pending || undefined}>
      <FilterRow
        views={views} current={current} active={picks.filter((p) => p.value !== (p.rest ?? "")).length}
        search={search && (
          <SearchField ref={field} label={search} defaultValue={asked} onChange={() => { clearTimeout(timer.current); timer.current = setTimeout(() => go({}), 250); }} />
        )}
        filters={(picks.length > 0 || children) && <>
          {picks.map((p) => (
            <Pick key={p.key} label={p.label} value={p.value} data-on={p.value !== (p.rest ?? "") || undefined} onChange={(e) => go({ [p.key]: e.target.value })}>
              {p.rest == null && <option value="">{p.label}</option>}
              {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Pick>
          ))}
          {children}
        </>}
        end={end}
      />
    </div>
  );
}
