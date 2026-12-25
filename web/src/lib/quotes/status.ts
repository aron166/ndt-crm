// Quote status taxonomy + presentation (labels + colors). Pure module so it's
// safe to import from both client components and the "use server" actions file
// (which may only *export* async functions — hence the const lives here).

// Quote lifecycle. Acceptance is NOT an order (decisions.md #9) — accepting a
// quote never advances the linked deal; Péter does that manually.
export const QUOTE_STATUSES = ["draft", "sent", "accepted", "rejected", "expired"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_META: Record<QuoteStatus, { label: string; color: string; bg: string }> = {
  draft:    { label: "Piszkozat", color: "var(--ui-text-muted)", bg: "var(--ui-surface-muted)" },
  sent:     { label: "Elküldve",  color: "var(--ui-text-muted)", bg: "var(--ui-surface-muted)" },
  accepted: { label: "Elfogadva", color: "var(--ui-success-text)", bg: "var(--ui-surface-muted)" },
  rejected: { label: "Elutasítva", color: "var(--ui-danger-text)", bg: "var(--ui-surface-muted)" },
  expired:  { label: "Lejárt",    color: "var(--ui-warning-text)", bg: "var(--ui-surface-muted)" },
};

/** The customer has it, or may have it already: what we hold must stay what they hold, so it is neither changed nor deleted. */
const FINAL_QUOTE_STATUSES: string[] = ["sending", "sent", "accepted"];
/** Once out, always out: marking it expired or rejected later does not take it back from the customer. */
export const isFinalQuote = (q: { status: string; sentAt: Date | null; acceptedAt: Date | null }): boolean =>
  FINAL_QUOTE_STATUSES.includes(q.status) || q.sentAt != null || q.acceptedAt != null;
/** The same rule for a query: the offers that can still be changed. */
export const OPEN_QUOTE = { status: { notIn: FINAL_QUOTE_STATUSES }, sentAt: null, acceptedAt: null };

/** The database also holds states outside the list ("sending"): shown plainly, never a crash. */
export function quoteStatusMeta(status: string): { label: string; color: string; bg: string } {
  return QUOTE_STATUS_META[status as QuoteStatus]
    ?? { ...QUOTE_STATUS_META.draft, label: status === "sending" ? "Küldés alatt" : status }; // PROPOSAL copy
}

export function quoteStatusLabel(status: string): string {
  return quoteStatusMeta(status).label;
}
