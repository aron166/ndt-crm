import { db } from "@/lib/db";
import { NOT_FA } from "@/lib/companies/filters";
import { loadSuppressionSet } from "@/lib/suppression";
import { pastCustomers } from "./past";

const TENANT_ID = 1;
// ponytail: every invoiced company is read and ranked in memory (under 200 on 2026-12-22), because the
// suppression rule and the phone fallback are code, not SQL. Rank in SQL when the cap is near.
const COMPANY_CAP = 1000;

export async function getPastCustomers(now: Date) {
  const stats = await db.invoice.groupBy({
    by: ["companyId"],
    // A credit note (negative amount) is not one more job.
    where: { tenantId: TENANT_ID, companyId: { not: null }, OR: [{ netAmount: null }, { netAmount: { gte: 0 } }] },
    _count: { _all: true }, _max: { year: true },
    orderBy: { _count: { companyId: "desc" } }, take: COMPANY_CAP,
  });
  const byId = new Map(stats.map((r) => [r.companyId!, { count: r._count._all, lastYear: r._max.year }]));
  const [companies, suppressed, calls] = await Promise.all([
    db.company.findMany({
      // Same default as the company list: no deleted rows, nobody under liquidation.
      where: { tenantId: TENANT_ID, id: { in: [...byId.keys()] }, deletedAt: null, AND: [NOT_FA] },
      select: {
        id: true, name: true, city: true, website: true, industryCode: true, teaorCode: true,
        contacts: {
          where: { tenantId: TENANT_ID },
          select: {
            id: true, phone: true, email: true, isPrimary: true, endedAt: true,
            person: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, deletedAt: true } },
          },
        },
      },
    }),
    loadSuppressionSet(TENANT_ID),
    db.interaction.findMany({
      where: { tenantId: TENANT_ID, type: "call", companyId: { in: [...byId.keys()] } },
      distinct: ["companyId"], orderBy: [{ companyId: "asc" }, { occurredAt: "desc" }, { id: "desc" }],
      select: { companyId: true, outcome: true, occurredAt: true },
    }),
  ]);
  const lastCalls = new Map(calls.map((i) => [i.companyId!, { outcome: i.outcome, at: i.occurredAt }]));
  return pastCustomers(companies, byId, suppressed, now, lastCalls);
}
