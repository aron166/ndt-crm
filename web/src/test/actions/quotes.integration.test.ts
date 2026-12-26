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

  it("what waits for an answer here is what waits on the dashboard, in net", async () => {
    const of = (await db.tenant.create({ data: { name: "IT Offers C", slug: `it-off-c-${mark}` } })).id;
    const companyId = (await db.company.create({ data: { tenantId: of, name: "Minta Kft." } })).id;
    const sent = async (n: number, outcome: string | null, o: object = {}) => {
      const lead = outcome && await db.lead.create({ data: { tenantId: of, companyId, subject: "IT", status: outcome === "open" ? "offer_sent" : outcome, outcome } });
      return db.quote.create({ data: { tenantId: of, companyId, leadId: lead ? lead.id : null, template: lead ? "big_service" : null, quoteNumber: `IT-${mark}-C${n}`, title: "IT", status: "sent", netAmount: n * 1000, grossAmount: n * 1270, sentAt: new Date(Date.now() - n * 86_400_000), ...o } });
    };
    await sent(1, "open"); await sent(2, "lost"); await sent(3, "won"); await sent(4, null); await sent(5, "open", { status: "draft" }); await sent(6, "lost", { template: null });
    current = of;
    const { waitingOffers } = await import("@/lib/quotes/waiting"), dashboard = await import("@/lib/dashboard/queries");
    const here = waitingOffers(await getQuotes(), new Date()).rows.map((r) => [r.id, r.sum, r.days]);
    expect(here).toHaveLength(2);
    expect(here).toEqual((await dashboard.offersOut(of, new Date())).map((o) => [o.id, o.sum, o.days]));
  });

  it("an offer made before the sale was lost and opened again waits for nobody, here and on the dashboard", async () => {
    const of = (await db.tenant.create({ data: { name: "IT Offers D", slug: `it-off-d-${mark}` } })).id, at = (days: number) => new Date(Date.now() - days * 86_400_000);
    const companyId = (await db.company.create({ data: { tenantId: of, name: "Minta Kft." } })).id;
    const lead = await db.lead.create({ data: { tenantId: of, companyId, subject: "IT", status: "offer_sent" } });
    const move = (fromStatus: string, toStatus: string, event: string, days: number) => db.leadStatusHistory.create({ data: { tenantId: of, leadId: lead.id, fromStatus, toStatus, event, at: at(days) } });
    await move("offer_sent", "lost", "lost", 20); await move("lost", "contacting", "reopened", 10);
    const offer = (n: number, days: number) => db.quote.create({ data: { tenantId: of, companyId, leadId: lead.id, template: "big_service", quoteNumber: `IT-${mark}-D${n}`, title: "IT", status: "sent", netAmount: 480_000, createdAt: at(days), sentAt: at(days) } });
    const [before, after] = [await offer(1, 55), await offer(2, 2)];
    current = of;
    const { shownState, waitingOffers } = await import("@/lib/quotes/waiting"), { offersOut } = await import("@/lib/dashboard/queries"), { standings } = await import("@/lib/opportunities/standing");
    const list = await getQuotes(), { rows, sum } = waitingOffers(list, new Date());
    expect(new Map(list.map((q) => [q.id, shownState(q)]))).toEqual(new Map([[before.id, "lost"], [after.id, "sent"]]));
    expect([rows.map((r) => r.id), sum]).toEqual([[after.id], (await standings(of, [lead])).get(lead.id)!.offer]);
    expect((await offersOut(of, new Date())).map((o) => o.id)).toEqual([after.id]);
  });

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
