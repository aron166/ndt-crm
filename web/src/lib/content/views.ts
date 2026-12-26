import type { InboxRow, InboxSections } from "./queries";

export type ColumnKey = "draft" | "in_review" | "changes" | "ai_working" | "live";

/** Where a piece of content stands, in the order it goes. */
export const COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: "draft", label: "Draft" },
  { key: "in_review", label: "Waiting for review" },
  { key: "changes", label: "Needs changes" },
  { key: "ai_working", label: "AI writing" },
  { key: "live", label: "Live" },
];

/** Null: a status without a place (archived). */
export function columnOf(status: string): ColumnKey | null {
  if (status === "changes_requested" || status === "rewrite_requested") return "changes";
  return COLUMNS.some((c) => c.key === status) ? (status as ColumnKey) : null;
}

/** Exactly the items a view shows, each once: the counts are the length of this. */
export function shownRows(x: InboxSections, mine: boolean): InboxRow[] {
  const all = mine ? x.mine : [...x.mine, ...x.otherReviewer, ...x.changesRequested, ...x.aiWorking, ...x.live];
  return [...new Map(all.map((r) => [r.id, r])).values()].filter((r) => columnOf(r.status));
}

export function inColumns(rows: InboxRow[]) {
  return COLUMNS.map((c) => ({ ...c, rows: rows.filter((r) => columnOf(r.status) === c.key) }));
}

const VERDICT: Record<string, string> = { approve: "approved", changes: "asked for changes", rewrite: "asked for a rewrite" };

/** "Anna approved, Béla not yet". Hungarian names: the given name is the last one. */
export function verdictWords(verdicts: InboxRow["verdicts"]): string {
  return verdicts.map((v) => `${v.reviewerName.split(" ").at(-1)} ${v.verdict ? (VERDICT[v.verdict] ?? v.verdict) : "not yet"}`).join(", ");
}

export function waitingWords(since: string | null, now: Date): string {
  if (!since) return "";
  const n = Math.floor((now.getTime() - new Date(since).getTime()) / 86_400_000);
  return n < 1 ? "today" : `${n} ${n === 1 ? "day" : "days"}`;
}

/** The same list with one thing changed. Any other filter starts again on page 1. */
export function contentHref(path: string, now: Record<string, string | undefined>, next: Record<string, string>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...now, page: undefined, ...next })) if (value) q.set(key, value);
  return q.size ? `${path}?${q}` : path;
}
