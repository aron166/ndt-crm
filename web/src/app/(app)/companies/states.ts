import type { MarkTone } from "@/components/Mark";

/** companies.pipeline_status in words. "1" is where everyone starts: it says nothing, so the list leaves it out. */
export const COMPANY_STATE: Record<string, { label: string; tone: MarkTone }> = {
  "0": { label: "Bin", tone: "lost" },
  "1": { label: "Not called", tone: "quiet" },
  "2": { label: "No answer", tone: "working" },
  "3": { label: "Interested", tone: "qualified" },
  "4": { label: "Not needed", tone: "lost" },
  "5": { label: "Wants it", tone: "offer" },
  "6": { label: "In progress", tone: "offer" },
  "7": { label: "Lost", tone: "lost" },
  "8": { label: "Won", tone: "accepted" },
};
/** The state worth showing in a row. */
export const stateOf = (status: string | null) => (status && status !== "1" ? COMPANY_STATE[status] ?? null : null);
