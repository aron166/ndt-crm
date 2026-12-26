// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The offer list on a real database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
let current = 0;
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => current }));
vi.mock("@/lib/actor", async (real) => ({ ...(await real<object>()), requireCrmUser: async () => null }));

describe.skipIf(!enabled)("getQuotes (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"], getQuotes: (typeof import("@/app/actions/quotes"))["getQuotes"], tenantId: number, other: number;
  const mark = Date.now();

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ getQuotes } = await import("@/app/actions/quotes"));
    tenantId = (await db.tenant.create({ data: { name: "IT Offers", slug: `it-off-${mark}` } })).id;
    other = (await db.tenant.create({ data: { name: "IT Offers B", slug: `it-off-b-${mark}` } })).id;
    const lead = await db.lead.create({ data: { tenantId, subject: "IT", status: "offer_sent" } });
    const person = await db.person.create({ data: { tenantId, firstName: "Anna", lastName: "Minta", phone: "+36 30 111 2233" } });
    const company = async (of: number) => (await db.company.create({ data: { tenantId: of, name: "Minta Kft." } })).id;
    const offer = (n: number, o: object) => db.quote.create({ data: { tenantId, quoteNumber: `IT-${mark}-${n}`, title: "IT", status: "sent", ...o } });
    const accepted = await offer(1, { status: "accepted", leadId: lead.id, companyId: await company(tenantId) });
    await offer(2, { personId: person.id });
    await offer(3, { tenantId: other, companyId: await company(other) });
    await db.work.create({ data: { tenantId, leadId: lead.id, quoteId: accepted.id, kind: "demo", title: "IT", acceptedAt: new Date(), acceptedVia: "call", nextDue: new Date() } });
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("gives this business's offers, with the number to call and the job made from it", async () => {
    current = tenantId;
    const rows = await getQuotes();
    expect(rows.map((q) => q.quoteNumber).sort()).toEqual([`IT-${mark}-1`, `IT-${mark}-2`]);
    expect(rows.find((q) => q.quoteNumber.endsWith("-1"))!.workId).toEqual(expect.any(Number));
    expect(rows.find((q) => q.quoteNumber.endsWith("-2"))).toMatchObject({ workId: null, phone: "+36 30 111 2233" });
    current = other;
    expect((await getQuotes()).map((q) => q.quoteNumber)).toEqual([`IT-${mark}-3`]);
  });
});
