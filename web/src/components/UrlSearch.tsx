"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { SearchField } from "@/components/frame/SearchField";
import { onLinkPressed } from "./asked-address";
import { filterWaits, useUrlFilter } from "./use-url-filter";

/** The search of a list. The address is the state; typing waits a moment before it asks the server. */
export function UrlSearch({ label, param = "q", value }: { label: string; param?: string; value: string }) {
  const [set] = useUrlFilter(), address = useSearchParams().toString();
  const [text, setText] = useState(value);
  const sent = useRef(value), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // The address changed by itself (a filter taken off, a saved view, Back, a link that overtook the word): the field follows.
  useEffect(() => { if (value !== sent.current && !filterWaits()) { sent.current = value; setText(value); } }, [value, address]);
  // A link called the word off before it arrived: the field says again what the list shows.
  useEffect(() => onLinkPressed(() => { if (sent.current !== value) { sent.current = value; setText(value); } }), [value]);
  const go = (v: string) => { clearTimeout(timer.current); if (v.trim() === sent.current) return; sent.current = v.trim(); set({ [param]: v.trim() }); };
  return (
    <SearchField label={label} value={text} autoComplete="off"
      onChange={(e) => { const v = e.target.value; setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => go(v), 300); }}
      onKeyDown={(e) => { if (e.key === "Enter") go(text); }} />
  );
}
