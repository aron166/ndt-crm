import { db } from "@/lib/db";
import { budapestDay } from "@/lib/day";
import { FACTS, factsOf } from "@/lib/work/read";
import { placeOf } from "@/lib/work/work";
import { fullName } from "@/lib/utils";
import { moneyOf, type Money } from "./money";

/** The money of every job of this business, read by the same rule as /work. */
export async function loadMoney(tenantId: number, now: Date): Promise<Money> {
  const rows = await db.work.findMany({ where: { tenantId, cancelledAt: null }, select: FACTS });
  return moneyOf(rows.map((w) => {
    const f = factsOf(w, now);
    return { id: w.id, place: placeOf(f), net: f.net, invoicedAt: f.invoicedAt, paymentDue: f.paymentDue, paidAt: f.paidAt };
  }), now);
}

export interface WaitingOffer { id: number; name: string; href: string; days: number; net: number | null }

/** Offers the customer holds and has not answered, the longest wait first. One of a sale that is over waits for nobody. */
export async function waitingOffers(tenantId: number, now: Date): Promise<WaitingOffer[]> {
  const rows = await db.quote.findMany({
    where: { tenantId, status: "sent", work: null, OR: [{ leadId: null }, { lead: { outcome: "open" } }] },
    select: { id: true, leadId: true, title: true, netAmount: true, currency: true, sentAt: true, createdAt: true, company: { select: { name: true } }, person: { select: { firstName: true, lastName: true } } },
  });
  return rows.map((q) => ({
    id: q.id, name: q.company?.name ?? (q.person ? fullName(q.person.firstName, q.person.lastName) : q.title), href: q.leadId != null ? `/leads/${q.leadId}` : `/quotes/${q.id}`,
    days: Math.max(0, budapestDay(now) - budapestDay(q.sentAt ?? q.createdAt)), net: q.currency === "HUF" && Number(q.netAmount) > 0 ? Number(q.netAmount) : null,
  })).sort((a, b) => b.days - a.days || b.id - a.id);
}
