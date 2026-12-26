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
});
