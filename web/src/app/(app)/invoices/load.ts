import { db } from "@/lib/db";

export const PAGE_SIZE = 50;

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
