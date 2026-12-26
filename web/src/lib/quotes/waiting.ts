import { budapestDay } from "@/lib/day";
import type { QuoteListItem } from "@/app/actions/quotes";

/** The days an answer is given; past it the line of an offer is full. */
export const WAIT_SCALE = 14;

export interface WaitingOffer { id: number; name: string; days: number; /** Null: no price, or not in forints. */ sum: number | null; /** Past the day it was good until. */ late: boolean; leadId: number | null }

/** An offer that is out and was good until a day that has passed. */
export const isStale = (q: Pick<QuoteListItem, "status" | "validUntil">, now: Date) => q.status === "sent" && q.validUntil != null && budapestDay(q.validUntil) < budapestDay(now);
export const daysSince = (d: Date, now: Date) => Math.max(0, budapestDay(now) - budapestDay(d));

/** PURE: the offers that are out, the one that waits longest first, and what they come to. Only forints add up. */
export function waitingOffers(quotes: readonly QuoteListItem[], now: Date): { rows: WaitingOffer[]; sum: number } {
  const rows = quotes.filter((q) => q.status === "sent").sort((a, b) => a.lastAt.getTime() - b.lastAt.getTime()).map((q) => ({
    id: q.id, name: q.companyName, leadId: q.leadId, days: daysSince(q.lastAt, now), late: isStale(q, now),
    sum: q.currency === "HUF" && q.grossAmount > 0 ? q.grossAmount : null,
  }));
  return { rows, sum: rows.reduce((n, r) => n + (r.sum ?? 0), 0) };
}

/** How full the line of a waiting offer is, 0 to 1. A fresh one still shows a dot. */
export const waitShare = (days: number) => Math.min(1, Math.max(0.02, days / WAIT_SCALE));
