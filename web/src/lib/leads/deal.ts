import { db } from "@/lib/db";
import { offerTypeOf } from "./lifecycle";
import { INVOICE_SENT_EVENT, INVOICE_TASK, type DealFacts, type OfferRef } from "./next-move";

// Which papers belong to the CURRENT job of a lead. A lead can be ordered more than once: when it leaves "ordered" for
// another open or lost stage, its offers, signed sheet and invoice are the previous job's.

type Client = Pick<typeof db, "leadStatusHistory" | "quote">;

/** When the previous order of this lead ended; null while it is on its first job. */
export async function jobStart(c: Client, tenantId: number, leadId: number): Promise<Date | null> {
  const left = await c.leadStatusHistory.findFirst({
    where: { tenantId, leadId, fromStatus: "ordered", toStatus: { notIn: ["ordered", "won"] } }, orderBy: { at: "desc" }, select: { at: true },
  });
  return left?.at ?? null;
}
export const sinceJob = (start: Date | null) => (start ? { createdAt: { gt: start } } : {});

export interface JobOffer extends OfferRef { status: string; template: string | null }
export interface JobOffers {
  count: number;
  /** The one "Elfogadta" is about: already accepted, else the one that went out last. */
  out: JobOffer | null;
  /** Made after that one and not handed over yet. */
  draft: JobOffer | null;
}

export async function jobOffers(c: Client, tenantId: number, leadId: number, start: Date | null): Promise<JobOffers> {
  const rows = await c.quote.findMany({
    where: { tenantId, leadId, template: { not: null }, ...sinceJob(start) }, orderBy: { id: "desc" },
    select: { id: true, quoteNumber: true, netAmount: true, status: true, template: true, sentAt: true },
  });
  const offers = rows.map((r) => ({ id: r.id, number: r.quoteNumber, net: Number(r.netAmount), status: r.status, template: r.template, sentAt: r.sentAt?.getTime() ?? 0 }));
  const sent = offers.filter((o) => o.status === "sent").sort((a, b) => b.sentAt - a.sentAt || b.id - a.id);
  const out = offers.find((o) => o.status === "accepted") ?? sent[0] ?? null;
  const draft = out?.status === "accepted" ? null : offers.find((o) => o.status === "draft" && o.id > (out?.id ?? 0)) ?? null;
  return { count: offers.length, out, draft };
}

/** Where the deal stands beyond its stage: what picks the one main button (next-move.ts). */
export async function loadDeal(tenantId: number, lead: {
  id: number; status: string | null; statusEnteredAt: Date | null; offerType: string | null; intent: string | null;
}): Promise<DealFacts> {
  const start = await jobStart(db, tenantId, lead.id);
  const own = { tenantId, leadId: lead.id };
  const [offers, sheet, invoiceEvent, invoiceTask, meetings] = await Promise.all([
    jobOffers(db, tenantId, lead.id, start),
    db.leadDocument.findFirst({ where: { ...own, kind: "completion", ...sinceJob(start) }, select: { id: true } }),
    db.leadStatusHistory.findFirst({ where: { ...own, event: INVOICE_SENT_EVENT, ...(start ? { at: { gt: start } } : {}) }, select: { id: true } }),
    // Closed on the task page instead of the button here.
    db.task.findFirst({ where: { ...own, status: "done", title: { startsWith: INVOICE_TASK }, ...sinceJob(start) }, select: { id: true } }),
    db.task.findMany({
      where: { ...own, type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { not: null } },
      select: { id: true, startsAt: true, bookingKind: true }, orderBy: { startsAt: "desc" },
    }),
  ]);
  const ref = (o: JobOffer | null): OfferRef | null => o && { id: o.id, number: o.number, net: o.net };
  const type = offerTypeOf(lead);
  // An ordered job: a visit from before the order is not its visit, and a demo never is.
  const entered = lead.status === "ordered" ? lead.statusEnteredAt : null;
  return {
    offers: offers.count, out: ref(offers.out), draft: ref(offers.draft),
    visitId: meetings.find((t) => t.bookingKind === "job" && (!entered || t.startsAt! > entered))?.id ?? null,
    demoId: meetings.find((t) => t.bookingKind !== "job")?.id ?? null,
    signed: sheet != null,
    invoiced: invoiceEvent != null || invoiceTask != null,
    onSite: type === "service",
  };
}
