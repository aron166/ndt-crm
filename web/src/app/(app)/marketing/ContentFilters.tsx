"use client";

import { useSearchParams } from "next/navigation";
import { Pick } from "@/components/frame/Pick";
import { useUrlFilter } from "@/components/use-url-filter";
import { CATEGORY_LABEL } from "@/lib/content/labels";
import { CONTENT_CATEGORIES } from "@/lib/content/types";
import { CONTENT_STATUSES, STATUS_LABELS } from "@/lib/marketing/types";

/** What a list of content can be narrowed to. The address holds it. */
export function ContentFilters({ campaigns, formats, status = false }: { campaigns: { id: number; name: string }[]; formats: string[]; /** Also by status: not on the live list. */ status?: boolean }) {
  const [set] = useUrlFilter(), now = useSearchParams();
  const pick = (key: string, label: string, options: [string | number, string][]) => (
    <Pick label={label} value={now.get(key) ?? ""} onChange={(e) => set({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </Pick>
  );
  return (
    <>
      {pick("category", "Type", CONTENT_CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]]))}
      {campaigns.length > 0 && pick("campaign", "Campaign", campaigns.map((c) => [c.id, c.name]))}
      {formats.length > 0 && pick("format", "Format", formats.map((x) => [x, x.replace(/_/g, " ")]))}
      {status && pick("status", "Status", CONTENT_STATUSES.filter((x) => x !== "archived").map((x) => [x, STATUS_LABELS[x]]))}
    </>
  );
}
