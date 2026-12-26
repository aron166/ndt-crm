import { budapestDay } from "@/lib/day";
import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { fullName } from "@/lib/utils";
import { factsOf, OPEN_WORK, ROW, type WorkRow } from "./read";
import { isFinished, ownDue, ownStep, placeName, placeOf } from "./work";

/** A job in the morning digest. Other programs read it over the API (GET /api/leads/digest), so its words, its dates and its fields stay as they are, whatever the screens say. */
export type DigestJob = Omit<WorkRow, "invoicedAt" | "paymentDue" | "paidAt" | "invoiceNumber">;

const LIMIT = 500;

/** The open jobs whose own step is due by the end of today, by that day. A late bill does not bring a job here before its work is due. */
export async function digestJobs(tenantId: number, now: Date): Promise<DigestJob[]> {
  const rows = await db.work.findMany({ where: { AND: [{ tenantId }, OPEN_WORK] }, select: ROW, orderBy: [{ nextDue: { sort: "asc", nulls: "last" } }, { id: "desc" }], take: LIMIT });
  return rows.map((w): DigestJob => {
    const f = factsOf(w, now), person = w.person && fullName(w.person.firstName, w.person.lastName);
    return {
      id: w.id, leadId: w.leadId, title: en(w.title), kind: f.kind, customer: w.company?.name ?? person ?? en(w.title), person: w.company ? person : null, owner: w.assignedTo?.name ?? null, ownerId: w.assignedToId,
      net: f.net, place: placeOf(f), label: placeName(f), step: ownStep(f), due: ownDue(f), finished: isFinished(f), acceptedAt: w.acceptedAt, endedAt: isFinished(f) ? w.cancelledAt ?? w.paidAt ?? w.doneAt : null,
    };
  }).filter((w) => w.due && budapestDay(w.due) <= budapestDay(now)).sort((a, b) => a.due!.getTime() - b.due!.getTime());
}
