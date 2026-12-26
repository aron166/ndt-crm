import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { pageParts } from "@/lib/page-parts";
import { OPEN_WORK, works, worksById, type WorkRow } from "@/lib/work/read";
import { isOverdue, isOwed } from "@/lib/work/work";
import { sumOf, type JobSum } from "./sums";

export const PAGE_SIZE = 50;
export const PAID_SIZE = 20;

/** The money of the jobs: what we wait for, what is still to be invoiced, and what was paid in the last year. The same rule as the money on the dashboard. */
export async function loadJobMoney(tenantId: number, now: Date, paidPage: number) {
  const where = {
    tenantId, paidAt: { gte: new Date(now.getTime() - 365 * 86_400_000) }, OR: [{ netAmount: null }, { netAmount: { not: 0 } }], // NOT 0 alone drops the ones without a price
  } satisfies Prisma.WorkWhereInput;
  const [open, all] = await Promise.all([works(tenantId, OPEN_WORK, now), db.work.aggregate({ where, _sum: { netAmount: true }, _count: { _all: true, netAmount: true } })]);
  const { page, parts: [cut] } = pageParts(paidPage, PAID_SIZE, [all._count._all]);
  const ids = cut.take === 0 ? [] : await db.work.findMany({ where, orderBy: [{ paidAt: "desc" }, { id: "desc" }], ...cut, select: { id: true } });
  const day = (w: WorkRow) => w.paymentDue?.getTime() ?? Infinity;
  const toCollect = open.filter(isOwed).sort((a, b) => (day(a) === day(b) ? 0 : day(a) - day(b)));
  return {
    toCollect, late: sumOf(toCollect.filter((w) => isOverdue(w, now))), toInvoice: open.filter((w) => w.place === "done"),
    paid: { rows: await worksById(tenantId, ids.map((w) => w.id), now), page, sum: { count: all._count._all, net: Number(all._sum.netAmount ?? 0), unpriced: all._count._all - all._count.netAmount } satisfies JobSum },
  };
}

/** The invoices brought in from outside: one page, how many each year has with this search, and what the shown ones come to in forints. */
export async function loadInvoices(tenantId: number, ask: { year: number | null; search: string; page: number }) {
  const found = { tenantId, ...(ask.search ? { companyName: { contains: ask.search, mode: "insensitive" as const } } : {}) };
  const where = { ...found, ...(ask.year ? { year: ask.year } : {}) };
  const [any, byYear, rows, sum] = await Promise.all([
    db.invoice.findFirst({ where: { tenantId }, select: { id: true } }),
    db.invoice.groupBy({ by: ["year"], where: found, _count: true, orderBy: { year: "desc" } }),
    db.invoice.findMany({
      where, orderBy: [{ issuedDate: { sort: "desc", nulls: "last" } }, { id: "desc" }], skip: (ask.page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: { id: true, invoiceNumber: true, issuedDate: true, netAmount: true, currency: true, companyName: true, company: { select: { id: true, name: true } } },
    }),
    db.invoice.aggregate({ where: { ...where, currency: "HUF" }, _sum: { netAmount: true } }),
  ]);
  const years = byYear.flatMap((y) => (y.year == null ? [] : [{ year: y.year, count: y._count }]));
  const all = byYear.reduce((n, y) => n + y._count, 0);
  return {
    any: any !== null, all, years, sum: Number(sum._sum.netAmount ?? 0), total: ask.year ? years.find((y) => y.year === ask.year)?.count ?? 0 : all,
    rows: rows.map((r) => ({ ...r, name: r.company?.name ?? r.companyName ?? "No name", net: r.netAmount == null ? null : Number(r.netAmount) })),
  };
}
export type InvoiceRow = Awaited<ReturnType<typeof loadInvoices>>["rows"][number];
