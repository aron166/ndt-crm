import { db } from "@/lib/db";
import { jobOf, kindOf, lastJobEnd, stoodAt, workDone, type Job, type Kind } from "@/lib/leads/kinds";

export interface Standing { kind: Kind; job: Job | null; /** Net price of the newest offer they hold for this job; null = none, or without a price. */ offer: number | null; }

/** Where each opportunity stands, read the same way on every screen: the stage, the offers of the current job and the history. */
export async function standings(tenantId: number, leads: { id: number; status: string | null; outcome: string }[]): Promise<Map<number, Standing>> {
  if (leads.length === 0) return new Map();
  const ids = leads.map((l) => l.id);
  const [quotes, history] = await Promise.all([
    db.quote.findMany({ where: { tenantId, leadId: { in: ids }, status: { in: ["sent", "accepted"] } }, select: { leadId: true, netAmount: true, createdAt: true }, orderBy: { id: "asc" } }),
    db.leadStatusHistory.findMany({ where: { tenantId, leadId: { in: ids } }, select: { leadId: true, fromStatus: true, toStatus: true, event: true, at: true }, orderBy: { id: "asc" } }),
  ]);
  const movesOf = Map.groupBy(history, (h) => h.leadId);
  const offerOf = Map.groupBy(quotes, (o) => o.leadId);
  return new Map(leads.map((l) => {
    const moves = movesOf.get(l.id) ?? [];
    const end = lastJobEnd(moves);
    const offer = (offerOf.get(l.id) ?? []).findLast((o) => !end || o.createdAt > end);
    return [l.id, {
      kind: kindOf({ status: l.status, outcome: l.outcome, offerOut: offer != null, stood: stoodAt(moves) }),
      job: l.outcome === "lost" ? null : jobOf({ status: l.status, workDone: workDone(moves) }),
      offer: offer?.netAmount == null ? null : Number(offer.netAmount),
    }];
  }));
}
