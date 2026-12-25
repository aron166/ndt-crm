// Hand-entered numbers on a published content item (ad and organic campaigns, until a connector exists).

export const METRIC_KEYS = ["impressions", "reactions", "comments", "clicks", "leads"] as const;
export const METRIC_LABEL: Record<string, string> = { impressions: "Impressions", reactions: "Reactions", comments: "Comments", clicks: "Clicks", leads: "Leads" };
export type MetricKey = (typeof METRIC_KEYS)[number];
export type Metrics = Partial<Record<MetricKey, number>>;

/** Validate input from a form or the client: known keys, whole non-negative numbers, blanks dropped. */
export function parseMetrics(input: Record<string, unknown>): Metrics | { error: string } {
  const out: Metrics = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!(METRIC_KEYS as readonly string[]).includes(key)) return { error: `Unknown metric: ${key}` };
    const v = typeof raw === "string" ? raw.trim() : raw;
    if (v === "" || v == null) continue;
    const n = typeof v === "number" ? v : /^\d+$/.test(String(v)) ? Number(v) : NaN;
    if (!Number.isSafeInteger(n) || n < 0) return { error: "Numbers must be whole and not negative" };
    out[key as MetricKey] = n;
  }
  return out;
}
