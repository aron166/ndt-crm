// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** The money and the waiting offers from a real database: own business only, and the same sums as the lists they lead to. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Dash";
const now = new Date(), days = (n: number) => new Date(now.getTime() + n * 86_400_000);

describe.skipIf(!enabled)("dashboard (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let q: typeof import("./queries");
  let works: (typeof import("@/lib/work/read"))["works"];
  let own: number, other: number;

  async function clean() {
    const of = { tenant: { name: { startsWith: MARK } } };
    await db.work.deleteMany({ where: of });
    await db.quote.deleteMany({ where: of });
    await db.lead.deleteMany({ where: of });
    await db.company.deleteMany({ where: of });
    await db.tenant.deleteMany({ where: { name: { startsWith: MARK } } });
  }
  async function seed(tenantId: number, net: number) {
    const company = await db.company.create({ data: { tenantId, name: `${MARK} cég` } });
    const lead = (outcome: string) => db.lead.create({ data: { tenantId, companyId: company.id, subject: MARK, status: outcome === "open" ? "offer_sent" : "lost", outcome } });
    const [open, lost] = [await lead("open"), await lead("lost")];
    let n = 0;
    const quote = (leadId: number, status: string, sentAt: Date) => db.quote.create({ data: { tenantId, companyId: company.id, leadId, quoteNumber: `${MARK}-${++n}`, title: MARK, template: "big_service", status, netAmount: net, sentAt } });
    await quote(open.id, "sent", days(-3)); await quote(open.id, "sent", days(-11)); await quote(open.id, "draft", days(-2)); await quote(lost.id, "sent", days(-20));
    const work = (data: object) => db.work.create({ data: { tenantId, leadId: open.id, companyId: company.id, title: MARK, kind: "service", netAmount: net, acceptedAt: days(-30), acceptedVia: "before", ...data } });
    await work({ nextDue: days(1) }); // to do
    await work({ doneAt: days(-2), nextDue: days(0) }); // to invoice
    await work({ doneAt: days(-2), nextDue: days(0), netAmount: null }); // to invoice, no price
    await work({ doneAt: days(-20), invoicedAt: days(-20), paymentDue: days(-4), nextDue: days(-4) }); // late
    await work({ doneAt: days(-20), invoicedAt: days(-5), nextDue: days(2) }); // no due date
    await work({ doneAt: days(-20), invoicedAt: days(-20), paidAt: now }); // paid
    await work({ cancelledAt: now, cancelReason: MARK });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    q = await import("./queries");
    ({ works } = await import("@/lib/work/read"));
    await clean();
    own = (await db.tenant.create({ data: { name: MARK, slug: "it-dash" } })).id;
    other = (await db.tenant.create({ data: { name: `${MARK} 2`, slug: "it-dash-2" } })).id;
    await seed(own, 100_000); await seed(other, 7);
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  it("sums only the own business, and what /work shows at the same place", async () => {
    const m = await q.loadMoney(own, now), list = await works(own, {}, now);
    const at = (place: string) => list.filter((w) => w.place === place && !w.finished).reduce((n, w) => n + (w.net ?? 0), 0);
    expect(m.toCollect).toMatchObject({ sum: at("invoiced"), count: 2, href: "/work?place=invoiced" });
    expect(m.toInvoice).toMatchObject({ sum: at("done"), count: 2, unpriced: 1 });
    expect(m).toMatchObject({ overdue: { sum: 100_000, count: 1 }, undated: 100_000 });
    expect(m.months.find((x) => x.now)).toMatchObject({ paid: 100_000, overdue: 100_000, coming: 0 });
  });
  it("offers without an answer, the longest wait first; not a draft, not one of a lost sale", async () => {
    expect((await q.waitingOffers(own, now)).map((o) => [o.days, o.net])).toEqual([[11, 100_000], [3, 100_000]]);
  });
  it("a business with nothing in it is all zeros", async () => {
    const empty = (await db.tenant.create({ data: { name: `${MARK} 3`, slug: "it-dash-3" } })).id;
    expect(await q.waitingOffers(empty, now)).toEqual([]);
    expect((await q.loadMoney(empty, now)).toCollect).toEqual({ sum: 0, count: 0, unpriced: 0, href: "/work" });
  });
});
