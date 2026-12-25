import type { Prisma } from "@prisma/client";
import { isSiteVisit } from "@/lib/booking/priority";
import type { OfferTemplate } from "@/lib/offers/offer";
import { OFFER_TYPE_BY_TEMPLATE } from "@/lib/offers/offer";
import { titleOf } from "@/lib/opportunities/title";
import { PROOF_MAX, PROOF_MIN, WORK_KIND_BY_TEMPLATE, WORK_KIND_LABEL, type AcceptedVia } from "./work";

/** Refuses from inside a transaction: everything rolls back and the person reads the message. */
export class Refused extends Error {}

export interface Yes { quoteId: number; via: AcceptedVia; /** The words of the proof: what they said, wrote or signed. */ note: string }
export const PROOF_NEEDED = "Write down how they said yes";
/** The step a person gets when an app hears a yes. */
export const CONFIRM_YES = "Elfogadta az ajánlatot: erősítsd meg"; // PROPOSAL copy
export const proofIssue = (note: string) => (note.trim().length < PROOF_MIN ? PROOF_NEEDED : note.length > PROOF_MAX ? "The note is too long" : null);

/** The visits agreed with them before the yes, of the kind this offer is about: they become the visits of the job. */
export async function agreedVisits(client: { task: Pick<Prisma.TransactionClient["task"], "findMany"> }, tenantId: number, leadId: number, demo: boolean, now: Date) {
  const rows = await client.task.findMany({
    where: { tenantId, leadId, workId: null, type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { gt: now } },
    orderBy: { startsAt: "asc" }, select: { id: true, startsAt: true, bookingKind: true },
  });
  return rows.filter((t) => isSiteVisit(t.bookingKind) !== demo).map((t) => ({ id: t.id, at: t.startsAt! }));
}

/**
 * The ONE place an offer is accepted: the offer, what the sale sells, and the job, in the transaction that also moves the sale
 * (lib/leads/service.ts). The caller holds the lock on the lead. One offer makes one job; the database refuses a second.
 */
export async function acceptIn(tx: Prisma.TransactionClient, a: {
  tenantId: number; userId: number; leadId: number; ownerId: number | null; personId: number | null; yes: Yes; now: Date; due: Date;
}): Promise<number> {
  const { tenantId, leadId, yes, now } = a;
  const issue = proofIssue(yes.note);
  if (issue) throw new Refused(issue);
  const q = await tx.quote.findFirst({
    where: { id: yes.quoteId, tenantId, leadId, template: { not: null }, status: { in: ["sent", "accepted"] }, work: { is: null } },
    select: {
      id: true, status: true, template: true, netAmount: true, companyId: true, personId: true, items: { select: { unitRate: true } },
      lead: { select: { companyId: true, subject: true, serviceInterest: true } },
    },
  });
  if (!q) throw new Refused("The offer changed in the meantime, refresh the page");
  if (q.items.length === 0 || q.items.some((i) => i.unitRate == null)) throw new Refused("This offer has no price. Make a new one with a price");
  const template = q.template as OfferTemplate;
  const { count } = await tx.quote.updateMany({ where: { id: q.id, tenantId, status: q.status }, data: { status: "accepted", acceptedAt: now } });
  if (count === 0) throw new Refused("The offer changed in the meantime, refresh the page");
  await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { offerType: OFFER_TYPE_BY_TEMPLATE[template] } });
  const visits = await agreedVisits(tx, tenantId, leadId, template === "demo", now);
  const work = await tx.work.create({
    data: {
      tenantId, leadId, quoteId: q.id, companyId: q.lead?.companyId ?? q.companyId, personId: a.personId ?? q.personId, assignedToId: a.ownerId,
      title: (q.lead && titleOf(q.lead)) || WORK_KIND_LABEL[WORK_KIND_BY_TEMPLATE[template]], kind: WORK_KIND_BY_TEMPLATE[template], netAmount: q.netAmount,
      acceptedAt: now, acceptedVia: yes.via, acceptedNote: yes.note.trim(), acceptedById: a.userId, nextDue: visits[0]?.at ?? a.due,
    },
    select: { id: true },
  });
  if (visits.length) await tx.task.updateMany({ where: { tenantId, id: { in: visits.map((v) => v.id) } }, data: { workId: work.id } });
  // An app may have asked whether they said yes: this is the answer.
  await tx.task.updateMany({ where: { tenantId, leadId, status: { in: ["created", "in_progress"] }, title: { startsWith: CONFIRM_YES } }, data: { status: "done", completedAt: now } });
  await tx.workEvent.create({ data: { tenantId, workId: work.id, event: "accepted", note: yes.note.trim(), actorUserId: a.userId, at: now } });
  return work.id;
}

/** The demos of a sale that ended, the ones that were neither held nor invoiced: called off, with their booked times. */
export async function dropDemos(tx: Prisma.TransactionClient, a: { tenantId: number; leadId: number; userId: number | null; now: Date }): Promise<void> {
  const why = "The opportunity was lost";
  // Somebody may be marking the invoice right now: wait for them, then look.
  await tx.$queryRaw`SELECT "id" FROM "works" WHERE "lead_id" = ${a.leadId} AND "tenant_id" = ${a.tenantId} ORDER BY "id" FOR UPDATE`;
  const open = await tx.work.findMany({
    where: { tenantId: a.tenantId, leadId: a.leadId, kind: "demo", doneAt: null, cancelledAt: null, invoicedAt: null, paidAt: null }, select: { id: true },
  });
  for (const { id } of open) {
    await tx.work.updateMany({ where: { id, tenantId: a.tenantId }, data: { cancelledAt: a.now, cancelReason: why, nextDue: null } });
    await tx.task.updateMany({ where: { tenantId: a.tenantId, workId: id, status: { in: ["created", "in_progress"] } }, data: { status: "cancelled" } });
    await tx.workEvent.create({ data: { tenantId: a.tenantId, workId: id, event: "cancelled", note: why, actorUserId: a.userId, at: a.now } });
  }
}
