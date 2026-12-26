import { db } from "@/lib/db";
import { waitingOffers, type WaitingOffer } from "@/lib/quotes/waiting";
import { pastRounds } from "@/lib/opportunities/standing";
import type { QuoteStatus } from "@/lib/quotes/status";
import { familyFirst } from "@/lib/utils";
import { OPEN_WORK, works, type WorkRow } from "@/lib/work/read";

/** Longer than the months of the chart and the days of "Lately". */
const HISTORY_DAYS = 200;
const NO_LIMIT = 100_000;

/** The jobs the dashboard speaks of, read once: every open one, and what was agreed or paid lately. */
export function dashboardJobs(tenantId: number, now: Date): Promise<WorkRow[]> {
  const since = { gte: new Date(now.getTime() - HISTORY_DAYS * 86_400_000) };
  return works(tenantId, { OR: [OPEN_WORK, { paidAt: since }, { acceptedAt: since }] }, now, NO_LIMIT);
}

/** Offers the customer holds and has not answered, the longest wait first: the same ones and the same sums as on /quotes. */
export async function offersOut(tenantId: number, now: Date): Promise<WaitingOffer[]> {
  const rows = await db.quote.findMany({
    where: { tenantId, status: "sent" },
    select: {
      id: true, quoteNumber: true, title: true, status: true, template: true, leadId: true, companyId: true, netAmount: true, currency: true, validUntil: true, sentAt: true, createdAt: true,
      company: { select: { name: true } }, person: { select: { firstName: true, lastName: true } }, lead: { select: { outcome: true } }, work: { select: { id: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const isPast = await pastRounds(tenantId, rows);
  return waitingOffers(rows.map((q) => ({
    id: q.id, quoteNumber: q.quoteNumber, title: q.title, status: q.status as QuoteStatus, leadId: q.template ? q.leadId : null, companyId: q.companyId,
    companyName: q.company?.name ?? familyFirst(q.person) ?? q.title, netAmount: Number(q.netAmount ?? 0), currency: q.currency, validUntil: q.validUntil,
    outcome: q.lead?.outcome ?? null, pastRound: isPast(q), lastAt: q.sentAt ?? q.createdAt, phone: null, workId: q.work?.id ?? null,
  })), now).rows;
}
