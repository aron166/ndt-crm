/** Longer than any send can run: past this the process died and nobody knows whether the mail went out. */
export const STUCK_SENDING_MS = 10 * 60_000;

/**
 * The state an offer is really in. One that is still "sending" long after the click goes back to what it was before it, so
 * the person can say which one is true: "Elküldtem", or send it again (see unsureTry).
 */
export function offerStatus(q: { status: string; sentAt: Date | null; updatedAt: Date }, now: number = Date.now()): string {
  if (q.status !== "sending" || now - q.updatedAt.getTime() < STUCK_SENDING_MS) return q.status;
  return q.sentAt ? "sent" : "draft";
}

/** The mail service remembers a key for 24 hours from its first use; an hour is kept in hand. */
export const KEY_REMEMBERED_MS = 23 * 3_600_000;

/** One audit row of an offer's sending: a try with its key, or the note that a try was refused for sure. */
export interface SendTry { id: number; at: Date; key?: string; refused?: number; /** A send that was confirmed. */ mailed?: boolean }

/**
 * The earlier try to ask about before sending again, or null when a repeat is safe. A try counts when nobody knows how it
 * ended: it was not refused, and no send was confirmed since. The same mail inside the service's memory is never delivered twice.
 */
export function unsureTry(tries: SendTry[], sentAt: Date | null, key: string, now: number = Date.now()): SendTry | null {
  const refused = new Set(tries.map((t) => t.refused));
  return tries.find((t) => t.key != null && !refused.has(t.id) && (sentAt == null || t.at > sentAt)
    && (t.key !== key || now - t.at.getTime() > KEY_REMEMBERED_MS)) ?? null;
}

/** It went out by mail, or nobody can say that it did not: it must never be undone as if the customer had nothing. */
export function mayHaveMailed(tries: SendTry[]): boolean {
  const refused = new Set(tries.map((t) => t.refused));
  return tries.some((t) => t.mailed || (t.key != null && !refused.has(t.id)));
}

/** Why an offer that counted as sent no longer waits for an answer. */
export const TAKEN_BACK = ["refused", "not_sent"] as const;
export type TakenBack = (typeof TAKEN_BACK)[number];
