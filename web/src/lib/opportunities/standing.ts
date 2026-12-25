import { db } from "@/lib/db";
import { kindOf, lastJobEnd, stoodAt, type Kind } from "@/lib/leads/kinds";

export interface Standing { kind: Kind; /** Net price of the newest offer they hold, or of the one they accepted; null = none, or without a price. */ offer: number | null }

/** Where each opportunity stands, read the same way on every screen: the stage, the offers of the current job and the history. */
export async function standings(tenantId: number, leads: { id: number; status: string | null; outcome: string }[]): Promise<Map<number, Standing>> {
  if (leads.length === 0) return new Map();
  const ids = leads.map((l) => l.id);
  const [quotes, history] = await Promise.all([
    db.quote.findMany({ where: { tenantId, leadId: { in: ids }, status: { in: ["sent", "accepted"] } }, select: { leadId: true, netAmount: true, createdAt: true, work: { select: { kind: true } } }, orderBy: { id: "asc" } }),
    db.leadStatusHistory.findMany({ where: { tenantId, leadId: { in: ids } }, select: { leadId: true, fromStatus: true, toStatus: true, event: true, at: true }, orderBy: { id: "asc" } }),
  ]);
  const movesOf = Map.groupBy(history, (h) => h.leadId);
  const offerOf = Map.groupBy(quotes, (o) => o.leadId);
  return new Map(leads.map((l) => {
    const moves = movesOf.get(l.id) ?? [];
    const end = lastJobEnd(moves);
    const accepted = l.status === "won";
    // A demo they said yes to is a job: it is no price they still think about, and not what the sale was won with.
    const offer = (offerOf.get(l.id) ?? []).findLast((o) => (!end || o.createdAt > end) && (accepted ? o.work != null && o.work.kind !== "demo" : o.work == null));
    return [l.id, {
      kind: kindOf({ status: l.status, outcome: l.outcome, offerOut: offer != null, stood: stoodAt(moves) }),
      offer: offer?.netAmount == null ? null : Number(offer.netAmount),
    }];
  }));
}
