import { db } from "@/lib/db";
import { offerStatus } from "@/lib/offers/sending";
import { offerTypeOf } from "./lifecycle";
import { INVOICE_SENT_EVENT, INVOICE_TASK, type DealFacts, type OfferRef, type Visit } from "./next-move";

// Which papers belong to the CURRENT job of a lead. A lead can be ordered more than once: when it leaves "ordered" for
// another open stage, or is lost, its offers, signed sheet and invoice are the previous job's.

type Client = Pick<typeof db, "leadStatusHistory" | "quote">;

/** When the previous job of this lead ended (the order was left, or the lead was lost); null while it is on its first one. */
export async function jobStart(c: Client, tenantId: number, leadId: number): Promise<Date | null> {
  const left = await c.leadStatusHistory.findFirst({
    where: { tenantId, leadId, OR: [{ fromStatus: "ordered", toStatus: { notIn: ["ordered", "won"] } }, { toStatus: "lost" }] }, orderBy: { at: "desc" }, select: { at: true },
  });
  return left?.at ?? null;
}
export const sinceJob = (start: Date | null) => (start ? { createdAt: { gt: start } } : {});

export interface JobOffer extends OfferRef { status: string; template: string | null }
export interface JobOffers {
  count: number;
  /** The one "Elfogadta" is about: the one that went out last. Once the lead is ordered, the one it was ordered on. */
  out: JobOffer | null;
  /** Made after that one and not handed over yet. */
  draft: JobOffer | null;
}

export async function jobOffers(c: Client, tenantId: number, leadId: number, start: Date | null, ordered: boolean): Promise<JobOffers> {
  const rows = await c.quote.findMany({
    where: { tenantId, leadId, template: { not: null }, ...sinceJob(start) }, orderBy: { id: "desc" },
    select: { id: true, quoteNumber: true, netAmount: true, status: true, template: true, sentAt: true, updatedAt: true, acceptedAt: true, documents: { where: { kind: "order" }, orderBy: { id: "asc" }, take: 1, select: { id: true } } },
  });
  // A first send that died half way: nobody knows whether it went out, so the person is asked again, as for a draft.
  const offers = rows.map((r) => ({ id: r.id, number: r.quoteNumber, net: Number(r.netAmount), status: offerStatus(r) === "draft" ? "draft" : r.status, template: r.template, sentAt: (r.sentAt ?? r.acceptedAt)?.getTime() ?? 0, acceptedAt: r.acceptedAt?.getTime() ?? 0, orderId: r.documents[0]?.id ?? Number.MAX_SAFE_INTEGER }));
  // "accepted" can also be set by hand on the Ajánlatok page: it decides nothing until the lead itself is ordered,
  // and then the offer the order document was made from stays the job's, whatever is marked later.
  const accepted = ordered ? offers.filter((o) => o.status === "accepted").sort((a, b) => a.orderId - b.orderId || b.acceptedAt - a.acceptedAt || b.id - a.id) : [];
  const wentOut = offers.filter((o) => o.status === "sent" || o.status === "accepted").sort((a, b) => b.sentAt - a.sentAt || b.id - a.id);
  const out = accepted[0] ?? wentOut[0] ?? null;
  const draft = accepted.length > 0 ? null : offers.find((o) => o.status === "draft" && o.id > (out?.id ?? 0)) ?? null;
  return { count: offers.length, out, draft };
}

export const offerRef = (o: JobOffer | null): OfferRef | null => o && { id: o.id, number: o.number, net: o.net, accepted: o.status === "accepted" };

/** Where the deal stands beyond its stage: what picks the one main button (next-move.ts). */
export async function loadDeal(tenantId: number, lead: {
  id: number; status: string | null; statusEnteredAt: Date | null; offerType: string | null; intent: string | null;
}): Promise<DealFacts> {
  const start = await jobStart(db, tenantId, lead.id);
  const own = { tenantId, leadId: lead.id };
  const [offers, sheet, invoiceEvent, invoiceTask, meetings] = await Promise.all([
    jobOffers(db, tenantId, lead.id, start, lead.status === "ordered" || lead.status === "won"),
    db.leadDocument.findFirst({ where: { ...own, kind: "completion", ...sinceJob(start) }, select: { id: true } }),
    db.leadStatusHistory.findFirst({ where: { ...own, event: INVOICE_SENT_EVENT, ...(start ? { at: { gt: start } } : {}) }, select: { id: true } }),
    // Closed on the task page instead of the button here.
    db.task.findFirst({ where: { ...own, status: "done", title: { startsWith: INVOICE_TASK }, ...sinceJob(start) }, select: { id: true } }),
    db.task.findMany({
      where: { ...own, type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { not: null } },
      select: { id: true, startsAt: true, bookingKind: true }, orderBy: { startsAt: "desc" },
    }),
  ]);
  const type = offerTypeOf(lead);
  // An ordered job: a visit from before the order is not its visit, and a demo never is.
  const entered = lead.status === "ordered" ? lead.statusEnteredAt : null;
  const jobVisits = meetings.filter((t) => t.bookingKind === "job" && (!entered || t.startsAt! > entered));
  const visit = (t: (typeof meetings)[number]): Visit => ({ id: t.id, at: t.startsAt!.getTime() });
  return {
    offers: offers.count, out: offerRef(offers.out), draft: offerRef(offers.draft),
    visitBooked: jobVisits.length > 0,
    visits: jobVisits.map(visit),
    demos: meetings.filter((t) => t.bookingKind !== "job").map(visit),
    signed: sheet != null,
    invoiced: invoiceEvent != null || invoiceTask != null,
    onSite: type === "service",
  };
}
