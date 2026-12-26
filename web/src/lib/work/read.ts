import { db } from "@/lib/db";
import { en } from "@/lib/en";
import type { Prisma } from "@prisma/client";
import { budapestDay } from "@/lib/day";
import { MAIN_PERSON } from "@/lib/opportunities/main-contact";
import { familyFirst } from "@/lib/utils";
import { dueOf, isFinished, placeLabel, placeOf, stepOf, type Place, type WorkFacts, type WorkKind } from "./work";

const VISITS = {
  where: { type: "meeting", status: { in: ["created", "in_progress"] }, startsAt: { not: null } },
  orderBy: { startsAt: "asc" }, select: { id: true, startsAt: true, bookingKind: true },
} satisfies Prisma.Work$tasksArgs;
export const FACTS = {
  id: true, kind: true, netAmount: true, nextDue: true, startedAt: true, doneAt: true, cancelledAt: true, invoicedAt: true, paymentDue: true, paidAt: true, tasks: VISITS,
} satisfies Prisma.WorkSelect;
type FactRow = Omit<Prisma.WorkGetPayload<{ select: typeof FACTS }>, "tasks"> & { tasks: { id: number; startsAt: Date | null; status?: string }[] };

/** The visit a job waits for: the next one ahead, else the last one that nobody closed yet. */
export function nextVisit(visits: { id: number; startsAt: Date | null }[], now: Date): { id: number; at: Date } | null {
  const open = visits.flatMap((v) => (v.startsAt ? [{ id: v.id, at: v.startsAt }] : [])).sort((a, b) => a.at.getTime() - b.at.getTime());
  return open.find((v) => v.at > now) ?? open.at(-1) ?? null;
}

export const openVisitsOf = <V extends { status?: string }>(tasks: V[]) => tasks.filter((t) => t.status == null || t.status === "created" || t.status === "in_progress");

export function factsOf(w: FactRow, now: Date): WorkFacts {
  return {
    kind: w.kind as WorkKind, net: w.netAmount == null ? null : Number(w.netAmount), nextDue: w.nextDue, startedAt: w.startedAt, doneAt: w.doneAt, cancelledAt: w.cancelledAt,
    invoicedAt: w.invoicedAt, paymentDue: w.paymentDue, paidAt: w.paidAt, visitAt: nextVisit(openVisitsOf(w.tasks), now)?.at ?? null,
  };
}

const ROW = {
  ...FACTS, title: true, leadId: true, invoiceNumber: true, acceptedAt: true, assignedToId: true,
  company: { select: { id: true, name: true } }, person: { select: { id: true, firstName: true, lastName: true } }, assignedTo: { select: { name: true } },
} satisfies Prisma.WorkSelect;

export interface WorkRow {
  id: number; leadId: number; title: string; kind: WorkKind; customer: string; person: string | null; owner: string | null; ownerId: number | null;
  net: number | null; place: Place; label: string; step: string | null; due: Date | null; finished: boolean; acceptedAt: Date;
  /** When it ended: paid, done for free, or cancelled. */
  endedAt: Date | null;
  /** Its bill. An advance goes out before the work is done, so the place does not say whether one is out: isOwed() does. */
  invoicedAt: Date | null; paymentDue: Date | null; paidAt: Date | null; invoiceNumber?: string | null;
}

type NameOf = (p: { firstName: string; lastName: string }) => string | null;
type Found = Prisma.WorkGetPayload<{ select: typeof ROW }>;

function rowOf(w: Found, now: Date, nameOf: NameOf): WorkRow {
  const f = factsOf(w, now), finished = isFinished(f), person = w.person && nameOf(w.person);
  return {
    id: w.id, leadId: w.leadId, title: en(w.title), kind: f.kind, customer: w.company?.name ?? person ?? en(w.title), person: w.company ? person : null, owner: w.assignedTo?.name ?? null, ownerId: w.assignedToId,
    net: f.net, place: placeOf(f), label: placeLabel(f), step: stepOf(f, now), due: dueOf(f, now), finished, acceptedAt: w.acceptedAt,
    endedAt: finished ? w.cancelledAt ?? w.paidAt ?? w.doneAt : null,
    invoicedAt: w.invoicedAt, invoiceNumber: w.invoiceNumber, paymentDue: w.paymentDue, paidAt: w.paidAt,
  };
}
const time = (d: Date | null) => d?.getTime() ?? 0;
/** Open ones by their date, then the newest finished. */
const inOrder = (a: WorkRow, b: WorkRow) => Number(a.finished) - Number(b.finished) || (a.finished ? time(b.endedAt) - time(a.endedAt) : time(a.due) - time(b.due));

/** Every job of this business that fits, read the same way for every screen. Every open one, however many; of the finished the newest `take`. */
export async function works(tenantId: number, where: Prisma.WorkWhereInput = {}, now: Date = new Date(), take = 500, nameOf: NameOf = familyFirst): Promise<WorkRow[]> {
  const find = (part: Prisma.WorkWhereInput, limit?: number) =>
    db.work.findMany({ where: { AND: [{ tenantId }, where, part] }, select: ROW, orderBy: [{ nextDue: { sort: "asc", nulls: "last" } }, { id: "desc" }], take: limit });
  const rows = await ("nextDue" in where ? find({}) : Promise.all([find(OPEN_WORK), find(FINISHED_WORK, take)]).then((parts) => parts.flat()));
  return rows.map((w) => rowOf(w, now, nameOf)).sort(inOrder);
}

/** These ones, in the order asked for: a page that was cut in the database. */
export async function worksById(tenantId: number, ids: number[], now: Date): Promise<WorkRow[]> {
  if (ids.length === 0) return [];
  const rows = new Map((await db.work.findMany({ where: { tenantId, id: { in: ids } }, select: ROW })).map((w) => [w.id, rowOf(w, now, familyFirst)]));
  return ids.flatMap((id) => rows.get(id) ?? []);
}

/** Not finished: the same rule as the CHECK in the database. */
export const OPEN_WORK = { nextDue: { not: null } } satisfies Prisma.WorkWhereInput;
export const FINISHED_WORK = { nextDue: null } satisfies Prisma.WorkWhereInput;

/** Companies we have a running job for: customers now, so no campaign treats them as strangers. */
export const companiesAtWork = async (tenantId: number): Promise<Set<number>> =>
  new Set((await db.work.findMany({ where: { tenantId, companyId: { not: null }, ...OPEN_WORK }, select: { companyId: true } })).map((w) => w.companyId!));

/** The open jobs somebody has to do something about by the end of today, for this person: their own and nobody's. */
export async function dueWorks(tenantId: number, userId: number | null, now: Date): Promise<WorkRow[]> {
  const rows = await works(tenantId, { ...OPEN_WORK, OR: [...(userId != null ? [{ assignedToId: userId }] : []), { assignedToId: null }] }, now);
  return rows.filter((w) => w.due && budapestDay(w.due) <= budapestDay(now));
}

export type WorkDetailRow = NonNullable<Awaited<ReturnType<typeof loadWork>>>;
export async function loadWork(tenantId: number, id: number) {
  return db.work.findFirst({
    where: { id, tenantId },
    select: {
      ...ROW, acceptedVia: true, acceptedNote: true, cancelReason: true, invoiceNumber: true,
      company: { select: { id: true, name: true, city: true } },
      person: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, contacts: { where: { endedAt: null }, orderBy: { id: "desc" }, select: { companyId: true, phone: true, email: true } } } },
      acceptedBy: { select: { name: true } },
      quote: { select: { id: true, quoteNumber: true } },
      lead: { select: { id: true, outcome: true, subject: true, serviceInterest: true, customFields: true, sourceApp: true, people: MAIN_PERSON, contact: { select: { personId: true, email: true, phone: true, person: { select: { id: true, email: true, phone: true } } } } } },
      documents: { orderBy: { id: "asc" }, select: { id: true, kind: true, number: true, createdAt: true } },
      events: { orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, event: true, note: true, at: true, actorUser: { select: { name: true } } } },
      tasks: { where: { type: "meeting" }, orderBy: { startsAt: "asc" }, select: { id: true, startsAt: true, bookingKind: true, status: true, siteAddress: true, siteSettlement: { select: { name: true } } } },
    },
  });
}
