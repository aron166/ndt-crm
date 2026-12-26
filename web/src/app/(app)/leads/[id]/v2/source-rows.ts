import { lostReasonLabel } from "@/lib/leads/lifecycle";
import { sourceLabel } from "@/lib/leads/sources";
import { callTypeLabel } from "@/lib/leads/outcomes";
import type { Row } from "./lead-types";

const MARKETING: Record<string, string> = {
  utm_source: "Ad source", utm_medium: "Ad medium", utm_campaign: "Ad campaign", utm_content: "Ad content", utm_term: "Ad term", referrer: "Came from", landing_variant: "Page variant", lead_score: "Score", priority: "Priority",
};

/** PURE: where it came from and what its end was, only what is known. One name per door, what the sender called it beside it. */
export function sourceRows(l: {
  sourceApp: string | null; source: string | null; campaign: string | null; outcome: string; lostReason: string | null; customFields: Record<string, unknown> | null;
  callTypeCounts: { callType: string | null; count: number }[];
}): Row[] {
  const cf = l.customFields ?? {}, door = sourceLabel(l.source, l.sourceApp);
  const raw = [...new Set([l.source, l.sourceApp].map((x) => x?.trim()).filter((x): x is string => !!x && x.toLowerCase() !== door.toLowerCase()))];
  return [
    { label: "Source", value: door, ...(raw.length > 0 ? { hint: `Sent as ${raw.join(", ")}` } : {}) },
    { label: "Campaign", value: l.campaign ?? "" },
    { label: "Lost because", value: l.outcome === "lost" && l.lostReason ? lostReasonLabel(l.lostReason) : "" },
    ...Object.entries(MARKETING).map(([k, label]) => ({ label, value: cf[k] == null ? "" : String(cf[k]) })),
    { label: "Calls", value: l.callTypeCounts.filter((c) => c.callType).map((c) => `${callTypeLabel(c.callType)}: ${c.count}`).join(", ") },
  ].filter((r) => r.value !== "");
}
