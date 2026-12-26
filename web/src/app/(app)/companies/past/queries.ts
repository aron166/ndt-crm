import { db } from "@/lib/db";
import { NOT_FA } from "@/lib/companies/filters";
import { loadSuppressionSet } from "@/lib/suppression";
import { invoiceStats, pastCustomers } from "./past";
import { currentTenantId } from "@/lib/access/current";

// ponytail: every invoice is read and ranked in memory, because pairing a cancelled invoice with its credit
// note, the suppression rule and the phone fallback are code, not SQL. Rank in SQL when this page gets slow.
const INVOICE_CAP = 20_000;

export async function getPastCustomers(now: Date) {
  const tenantId = await currentTenantId();
  const [invoices, paid] = await Promise.all([
    db.invoice.findMany({
      where: { tenantId, companyId: { not: null } },
      select: { companyId: true, netAmount: true, year: true, invoiceNumber: true }, orderBy: { id: "desc" }, take: INVOICE_CAP,
    }),
    // What was sold and paid in the CRM itself. Its invoice may be imported too: one number is one sale.
    db.work.findMany({
      where: { tenantId, companyId: { not: null }, paidAt: { not: null }, cancelledAt: null },
      select: { companyId: true, netAmount: true, paidAt: true, invoiceNumber: true }, orderBy: { id: "desc" }, take: INVOICE_CAP,
    }),
  ]);
  const imported = new Set(invoices.map((i) => i.invoiceNumber?.trim()).filter(Boolean));
  const jobs = paid.filter((w) => Number(w.netAmount ?? 1) !== 0 && !imported.has(w.invoiceNumber?.trim()));
  const byId = invoiceStats([...invoices, ...jobs.map((w) => ({ ...w, year: w.paidAt!.getFullYear() }))]
    .map((i) => ({ companyId: i.companyId!, net: i.netAmount == null ? null : Number(i.netAmount), year: i.year })));
  // The latest word counts: no transcript waiting to be read, no row a later one corrected.
  const spoken = { tenantId, type: "call", companyId: { in: [...byId.keys()] }, supersededBy: { none: {} } };
  const latest = { distinct: ["companyId" as const], orderBy: [{ companyId: "asc" as const }, { occurredAt: "desc" as const }, { id: "desc" as const }] };
  const [companies, suppressed, calls, answers] = await Promise.all([
    db.company.findMany({
      // Same default as the company list: no deleted rows, nobody under liquidation.
      where: { tenantId, id: { in: [...byId.keys()] }, deletedAt: null, AND: [NOT_FA] },
      select: {
        id: true, name: true, city: true, website: true, pipelineStatus: true, industryCode: true, teaorCode: true,
        contacts: {
          where: { tenantId },
          select: {
            id: true, phone: true, email: true, isPrimary: true, endedAt: true,
            person: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, deletedAt: true } },
          },
        },
      },
    }),
    loadSuppressionSet(tenantId),
    db.interaction.findMany({
      where: { ...spoken, OR: [{ outcome: null }, { outcome: { not: "transcribed" } }] }, ...latest,
      select: { companyId: true, outcome: true, occurredAt: true },
    }),
    // "Do not call" stands until the customer wants something again, whatever was logged in between.
    db.interaction.findMany({
      where: { ...spoken, outcome: { in: ["not_interested", "interested", "wants", "wants_offer", "offer_accepted", "callback_requested", "meeting_booked"] } }, ...latest,
      select: { companyId: true, outcome: true },
    }),
  ]);
  const lastCalls = new Map(calls.map((i) => [i.companyId!, { outcome: i.outcome, at: i.occurredAt }]));
  return pastCustomers(companies, byId, suppressed, now, lastCalls, new Set(answers.filter((i) => i.outcome === "not_interested").map((i) => i.companyId!)));
}
