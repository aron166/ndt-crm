"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Pick } from "@/components/frame/Pick";
import { CATEGORY_LABEL } from "@/lib/content/labels";
import { CONTENT_CATEGORIES } from "@/lib/content/types";
import { contentHref } from "@/lib/content/views";
import { CONTENT_STATUSES, STATUS_LABELS } from "@/lib/marketing/types";

/** What a list of content can be narrowed to. The address holds it. */
export function ContentFilters({ path, campaigns, formats, status = false }: { path: string; campaigns: { id: number; name: string }[]; formats: string[]; /** Also by status: not on the live list. */ status?: boolean }) {
  const router = useRouter(), now = Object.fromEntries(useSearchParams().entries());
  const pick = (key: string, label: string, options: [string | number, string][]) => (
    <Pick label={label} value={now[key] ?? ""} onChange={(e) => router.push(contentHref(path, now, { [key]: e.target.value }), { scroll: false })}>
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
