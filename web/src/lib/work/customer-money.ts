import type { Prisma } from "@prisma/client";
import { budapestDay } from "@/lib/day";
import { db } from "@/lib/db";

export interface CustomerMoney {
  /** Invoiced and not paid, net. */
  owes: number;
  /** Days since the first of those was due; 0 = not late. */
  lateDays: number;
  /** Paid so far, net. */
  paid: number;
}
interface JobMoney { net: number | null; invoicedAt: Date | null; paymentDue: Date | null; paidAt: Date | null }

/** PURE: what a customer owes and has paid, from their jobs. */
export function moneyOf(jobs: JobMoney[], now: Date): CustomerMoney {
  const sum = (of: JobMoney[]) => of.reduce((n, w) => n + (w.net ?? 0), 0);
  const unpaid = jobs.filter((w) => w.invoicedAt && !w.paidAt && w.net);
  const due = unpaid.flatMap((w) => (w.paymentDue ? [budapestDay(now) - budapestDay(w.paymentDue)] : []));
  return { owes: sum(unpaid), lateDays: Math.max(0, ...due), paid: sum(jobs.filter((w) => w.paidAt)) };
}

/** What this company or person owes and has paid on their jobs here. */
export async function customerMoney(tenantId: number, of: Prisma.WorkWhereInput, now: Date = new Date()): Promise<CustomerMoney> {
  const rows = await db.work.findMany({
    where: { AND: [{ tenantId, cancelledAt: null, OR: [{ invoicedAt: { not: null } }, { paidAt: { not: null } }] }, of] },
    select: { netAmount: true, invoicedAt: true, paymentDue: true, paidAt: true },
  });
  return moneyOf(rows.map(({ netAmount, ...w }) => ({ ...w, net: netAmount == null ? null : Number(netAmount) })), now);
}
