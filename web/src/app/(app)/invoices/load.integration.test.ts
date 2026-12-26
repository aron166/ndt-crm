// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** The imported invoices on a real database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));

describe.skipIf(!enabled)("the invoice list (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"], load: (typeof import("./load"))["loadInvoices"], tenantId: number, empty: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ loadInvoices: load } = await import("./load"));
    const mark = Date.now();
    tenantId = (await db.tenant.create({ data: { name: "IT Invoices", slug: `it-inv-${mark}` } })).id;
    empty = (await db.tenant.create({ data: { name: "IT Invoices B", slug: `it-inv-b-${mark}` } })).id;
    const invoice = (companyName: string, year: number | null, netAmount: number, currency = "HUF") => ({ tenantId, companyName, year, netAmount, currency, issuedDate: year ? new Date(`${year}-05-01`) : null });
    await db.invoice.createMany({ data: [invoice("Minta Kft.", 2025, 100), invoice("Minta Kft.", 2024, 40), invoice("Próba Zrt.", 2025, 7), invoice("Próba Zrt.", 2025, 900, "EUR"), invoice("Minta Kft.", null, 1)] });
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("every number is of the rows it stands beside, and only forints add up", async () => {
    const all = await load(tenantId, { year: null, search: "", page: 1 });
    expect(all).toMatchObject({ any: true, all: 5, total: 5, sum: 148, years: [{ year: 2025, count: 3 }, { year: 2024, count: 1 }] });
    expect(all.rows).toHaveLength(5);
    expect(all.rows.at(-1)!.issuedDate).toBeNull();
    const minta = await load(tenantId, { year: 2025, search: "minta", page: 1 });
    expect(minta).toMatchObject({ all: 3, total: 1, sum: 100 });
    expect(minta.rows.map((r) => r.name)).toEqual(["Minta Kft."]);
  });

  it("another business sees none of them", async () => {
    expect(await load(empty, { year: null, search: "", page: 1 })).toMatchObject({ any: false, total: 0, sum: 0, rows: [] });
  });

  it("the jobs: an advance waits for its money before the work is done, and every payment of the year counts, not the newest 500", async () => {
    const { loadJobMoney } = await import("./load");
    const now = new Date("2026-12-26T10:00:00Z"), at = (days: number) => new Date(now.getTime() + days * 86_400_000);
    const { id: leadId } = await db.lead.create({ data: { tenantId, source: "phone", channel: "phone", status: "won", outcome: "won" } });
    const jobs = (rows: object[]) => db.work.createMany({ data: rows.map((o) => ({ tenantId, leadId, title: "IT", kind: "service", acceptedAt: at(-900), acceptedVia: "before", ...o })) });
    await jobs([
      { title: "advance", netAmount: 500, nextDue: at(20), invoicedAt: at(-9), paymentDue: at(-2) }, { title: "billed", netAmount: 70, nextDue: at(5), doneAt: at(-3), invoicedAt: at(-3), paymentDue: at(5) },
      { title: "no day", netAmount: null, nextDue: at(5), doneAt: at(-3), invoicedAt: at(-3) }, { title: "done", netAmount: 9, nextDue: at(1), doneAt: at(-1) },
      { title: "paid ahead", netAmount: 1000, nextDue: at(20), invoicedAt: at(-9), paidAt: at(-0.5) }, { title: "to do", netAmount: 1, nextDue: at(3) },
      ...Array.from({ length: 520 }, (_, i) => ({ netAmount: i === 0 ? null : 2, doneAt: at(-300), invoicedAt: at(-300), paidAt: at(-i / 2 - 1) })),
      { netAmount: 0, doneAt: at(-1), paidAt: at(-1) }, { netAmount: 4, cancelledAt: at(-1), cancelReason: "IT" }, { netAmount: 8, doneAt: at(-500), invoicedAt: at(-500), paidAt: at(-400) },
    ]);
    const money = await loadJobMoney(tenantId, now, 1);
    expect(money.toCollect.map((w) => w.title)).toEqual(["advance", "billed", "no day"]);
    expect(money.late).toEqual({ count: 1, net: 500, unpriced: 0 });
    expect(money.toInvoice.map((w) => w.title)).toEqual(["done"]);
    expect(money.paid.sum).toEqual({ count: 521, net: 1000 + 519 * 2, unpriced: 1 });
    expect([money.paid.rows.length, money.paid.rows[0].title]).toEqual([20, "paid ahead"]);
    const end = await loadJobMoney(tenantId, now, 99);
    expect([end.paid.page, end.paid.rows.length]).toEqual([27, 1]);
    expect(await loadJobMoney(empty, now, 1)).toMatchObject({ toCollect: [], toInvoice: [], paid: { rows: [], sum: { count: 0, net: 0 } } });
    await db.work.deleteMany({ where: { tenantId } });
  });
});
