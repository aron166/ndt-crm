/** Longer than any send can run: past this the process died and nobody knows whether the mail went out. */
export const STUCK_SENDING_MS = 10 * 60_000;

/**
 * The state an offer is really in. One that is still "sending" long after the click goes back to what it was before it, so
 * the person can say which one is true: "Elküldtem", or send it again (the same mail is never delivered twice, see sendLeadOffer).
 */
export function offerStatus(q: { status: string; sentAt: Date | null; updatedAt: Date }, now: number = Date.now()): string {
  if (q.status !== "sending" || now - q.updatedAt.getTime() < STUCK_SENDING_MS) return q.status;
  return q.sentAt ? "sent" : "draft";
}
