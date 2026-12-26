"use client";

import { Pick } from "@/components/frame/Pick";
import { useUrlFilter } from "./use-url-filter";

/** A select of a filter row whose choice is in the address. */
export function UrlPick({ label, param, value, options }: { label: string; param: string; value: string; options: { value: string; label: string }[] }) {
  const [set] = useUrlFilter();
  return (
    <Pick label={label} value={value} onChange={(e) => set({ [param]: e.target.value })}>
      <option value="">{label}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </Pick>
  );
}
