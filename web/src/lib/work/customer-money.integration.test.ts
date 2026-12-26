// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** What a customer owes, read from the jobs of one business. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const now = new Date("2026-03-11T11:00:00Z");
const at = (days: number) => new Date(Date.UTC(2026, 2, 11 + days, 9));

describe.skipIf(!enabled)("what a customer owes (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let customerMoney: (typeof import("./customer-money"))["customerMoney"];
  const tenants: number[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ customerMoney } = await import("./customer-money"));
  });
  afterAll(async () => {
    const mine = { tenantId: { in: tenants } };
    await db.work.deleteMany({ where: mine }); await db.lead.deleteMany({ where: mine }); await db.company.deleteMany({ where: mine });
    await db.tenant.deleteMany({ where: { id: { in: tenants } } });
    await db.$disconnect();
  });

  it("counts the unpaid invoices of this company here, not a cancelled job and not another business", async () => {
    const mark = `it-money-${Date.now()}`;
    const make = async (slug: string) => {
      const tenantId = (await db.tenant.create({ data: { name: slug, slug } })).id;
      tenants.push(tenantId);
      const companyId = (await db.company.create({ data: { tenantId, name: slug } })).id;
      const leadId = (await db.lead.create({ data: { tenantId, companyId, subject: slug, status: "won", outcome: "won" } })).id;
      const job = (o: object) => db.work.create({ data: { tenantId, leadId, companyId, title: slug, kind: "service", netAmount: 1000, acceptedAt: at(-30), acceptedVia: "before", doneAt: at(-20), ...o } });
      return { tenantId, companyId, job };
    };
    const a = await make(mark), b = await make(`${mark}-b`);
    await a.job({ invoicedAt: at(-19), paymentDue: at(-4), nextDue: at(-4) });
    await a.job({ invoicedAt: at(-19), paymentDue: at(-4), paidAt: at(-5), netAmount: 700 });
    await a.job({ doneAt: null, cancelledAt: at(-1), cancelReason: "IT" });
    await a.job({ nextDue: at(1) });
    await b.job({ invoicedAt: at(-19), paymentDue: at(-4), nextDue: at(-4) });
    expect(await customerMoney(a.tenantId, { companyId: a.companyId }, now)).toEqual({ owes: 1000, lateDays: 4, paid: 700 });
    expect(await customerMoney(b.tenantId, { companyId: a.companyId }, now)).toEqual({ owes: 0, lateDays: 0, paid: 0 });
  });
});
