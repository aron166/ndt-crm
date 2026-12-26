import { budapestDay } from "@/lib/day";
import type { QuoteListItem } from "@/app/actions/quotes";

/** The days an answer is given; past it the line of an offer is full. */
export const WAIT_SCALE = 14;

export interface WaitingOffer { id: number; name: string; days: number; /** Net. Null: no price, or not in forints. */ sum: number | null; /** Past the day it was good until. */ late: boolean; leadId: number | null }

/** The state an offer has on screen: the stored one, or that its sale ended before they answered. */
export type ShownState = QuoteListItem["status"] | "lost" | "won";
/** PURE: one that is out waits for an answer only while its sale is open, and only in the round it was made in. */
export function shownState(q: Pick<QuoteListItem, "status" | "outcome" | "workId" | "pastRound">): ShownState {
  if (q.status !== "sent") return q.status;
  return q.outcome === "lost" || q.pastRound ? "lost" : q.workId != null || (q.outcome != null && q.outcome !== "open") ? "won" : "sent";
}

/** An offer that is out and was good until a day that has passed. */
export const isStale = (q: Pick<QuoteListItem, "status" | "outcome" | "workId" | "pastRound" | "validUntil">, now: Date) => shownState(q) === "sent" && q.validUntil != null && budapestDay(q.validUntil) < budapestDay(now);
export const daysSince = (d: Date, now: Date) => Math.max(0, budapestDay(now) - budapestDay(d));

/** PURE: the offers that wait for an answer, the longest wait first, and what they come to in net. Only forints add up. */
export function waitingOffers(quotes: readonly QuoteListItem[], now: Date): { rows: WaitingOffer[]; sum: number } {
  const rows = quotes.filter((q) => shownState(q) === "sent").sort((a, b) => a.lastAt.getTime() - b.lastAt.getTime()).map((q) => ({
    id: q.id, name: q.companyName, leadId: q.leadId, days: daysSince(q.lastAt, now), late: isStale(q, now),
    sum: q.currency === "HUF" && q.netAmount > 0 ? q.netAmount : null,
  }));
  return { rows, sum: rows.reduce((n, r) => n + (r.sum ?? 0), 0) };
}

/** How full the line of a waiting offer is, 0 to 1. A fresh one still shows a dot. */
export const waitShare = (days: number) => Math.min(1, Math.max(0.02, days / WAIT_SCALE));
