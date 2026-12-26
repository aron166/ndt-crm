import { db } from "@/lib/db";
import { isSiteVisit } from "@/lib/booking/priority";
import { offerStatus } from "@/lib/offers/sending";
import type { DealFacts, OfferRef, Visit } from "./next-move";

// Which offers belong to the CURRENT round of a sale: when it was lost and opened again, the older ones were refused with it.

/** The order got its own record (carry_over_works): the round goes on. */
const JOB_SPLIT = "job_split";

type Client = Pick<typeof db, "leadStatusHistory" | "quote">;

/** When the round before this one ended (lost, or an order that was left before jobs had a record); null on the first one. */
export async function jobStart(c: Client, tenantId: number, leadId: number): Promise<Date | null> {
  const left = await c.leadStatusHistory.findFirst({
    where: { tenantId, leadId, OR: [{ fromStatus: "ordered", toStatus: { notIn: ["ordered", "won"] }, event: { not: JOB_SPLIT } }, { toStatus: "lost" }] }, orderBy: { at: "desc" }, select: { at: true },
  });
  return left?.at ?? null;
}
export const sinceJob = (start: Date | null) => (start ? { createdAt: { gt: start } } : {});

/** A price is out with them, or was accepted and is no job yet: past a demo that is off, the sale stands there. */
export const priceOut = async (c: Client, tenantId: number, leadId: number): Promise<boolean> =>
  (await c.quote.findFirst({ where: { tenantId, leadId, status: { in: ["sent", "accepted"] }, template: { not: null }, NOT: { template: "demo" }, work: { is: null }, ...sinceJob(await jobStart(c, tenantId, leadId)) }, select: { id: true } })) != null;

/** Any offer of this round is with them, or on its way. */
export const offerOut = async (c: Client, tenantId: number, leadId: number): Promise<boolean> =>
  (await c.quote.findFirst({ where: { tenantId, leadId, status: { in: ["sent", "accepted", "sending"] }, work: { is: null }, ...sinceJob(await jobStart(c, tenantId, leadId)) }, select: { id: true } })) != null;

export interface JobOffer extends OfferRef { status: string; template: string | null }
export interface JobOffers {
  /** The one "Accepted" is about: the one that went out last and has no job yet. */
  out: JobOffer | null;
  /** All of those, the last one first. */
  outs: JobOffer[];
  /** Made after that one and not handed over yet. */
  draft: JobOffer | null;
}

export async function jobOffers(c: Client, tenantId: number, leadId: number, start: Date | null): Promise<JobOffers> {
  const rows = await c.quote.findMany({
    // An accepted offer is a job (works), and nothing more is asked about it here.
    where: { tenantId, leadId, template: { not: null }, work: { is: null }, ...sinceJob(start) }, orderBy: { id: "desc" },
    select: { id: true, quoteNumber: true, netAmount: true, status: true, template: true, sentAt: true, updatedAt: true, acceptedAt: true },
  });
  // A first send that died half way: nobody knows whether it went out, so the person is asked again, as for a draft.
  const offers = rows.map((r) => ({ id: r.id, number: r.quoteNumber, net: Number(r.netAmount), status: offerStatus(r) === "draft" ? "draft" : r.status, template: r.template, sentAt: (r.sentAt ?? r.acceptedAt)?.getTime() ?? 0 }));
  // "accepted" without a job was marked by hand on the offers page: the yes still has to be confirmed.
  const wentOut = offers.filter((o) => o.status === "sent" || o.status === "accepted").sort((a, b) => b.sentAt - a.sentAt || b.id - a.id);
  const out = wentOut[0] ?? null;
  return { out, outs: wentOut, draft: offers.find((o) => o.status === "draft" && o.id > (out?.id ?? 0)) ?? null };
}

export const offerRef = <O extends JobOffer | null>(o: O) => (o && { id: o.id, number: o.number, net: o.net, ...(o.template === "demo" ? { demo: true } : {}) }) as O extends null ? null : OfferRef;

/** Where the sale stands beyond its stage: what picks the one main button (next-move.ts). */
export async function loadDeal(tenantId: number, lead: { id: number }): Promise<DealFacts> {
  const start = await jobStart(db, tenantId, lead.id);
  const own = { tenantId, leadId: lead.id };
  const [offers, meetings, demoWork] = await Promise.all([
    jobOffers(db, tenantId, lead.id, start),
    // The visits of a job are on the job.
    db.task.findMany({
      where: { ...own, workId: null, type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { not: null } },
      select: { id: true, startsAt: true, bookingKind: true }, orderBy: { startsAt: "desc" },
    }),
    db.work.findFirst({ where: { ...own, kind: "demo", doneAt: null, cancelledAt: null }, orderBy: { id: "desc" }, select: { id: true } }),
  ]);
  const visit = (t: (typeof meetings)[number]): Visit => ({ id: t.id, at: t.startsAt!.getTime() });
  return {
    out: offerRef(offers.out), outs: offers.outs.map((o) => offerRef(o)), draft: offerRef(offers.draft),
    visits: meetings.filter((t) => isSiteVisit(t.bookingKind)).map(visit),
    demos: meetings.filter((t) => !isSiteVisit(t.bookingKind)).map(visit),
    demoWorkId: demoWork?.id ?? null,
  };
}
