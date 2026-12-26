// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Who was contacted and what comes next, for the company list, on a real database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const now = new Date(), days = (n: number) => new Date(now.getTime() + n * 86_400_000);

describe.skipIf(!enabled)("company list (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  const tenants: number[] = [];
  let tenantId: number;
  const id: Record<string, number> = {};

  async function clean() {
    const mine = { tenantId: { in: tenants } };
    await db.work.deleteMany({ where: mine }); await db.interaction.deleteMany({ where: mine }); await db.task.deleteMany({ where: mine });
    await db.opportunityPerson.deleteMany({ where: { lead: mine } }); await db.lead.deleteMany({ where: mine });
    await db.person.deleteMany({ where: mine }); await db.company.deleteMany({ where: mine }); await db.tenant.deleteMany({ where: { id: { in: tenants } } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    const mark = `it-companies-${Date.now()}`;
    const tenant = async (slug: string) => { const t = (await db.tenant.create({ data: { name: slug, slug } })).id; tenants.push(t); return t; };
    tenantId = await tenant(mark);
    const other = await tenant(`${mark}-b`);
    const company = async (name: string, o: object = {}) => (id[name] = (await db.company.create({ data: { tenantId, name, ...o } })).id);
    const lead = (companyId: number, o: object = {}) => db.lead.create({ data: { tenantId, companyId, subject: "IT", status: "new", ...o } });
    const call = (o: object, at = days(-2)) => db.interaction.create({ data: { tenantId, type: "call", occurredAt: at, ...o } });

    await call({ companyId: await company("own") });
    await call({ leadId: (await lead(await company("lead"))).id }, days(-3));
    const person = await db.person.create({ data: { tenantId, firstName: "Anna", lastName: "Minta" } });
    const withPerson = await lead(await company("person"));
    await db.opportunityPerson.create({ data: { tenantId, leadId: withPerson.id, personId: person.id, isMain: true, roles: ["asked"] } });
    await call({ personId: person.id }, days(-4));
    await company("old", { lastInteractionDate: days(-400) });
    await lead(await company("nobody"), { nextAction: "First call", nextDue: days(-1) });
    await db.company.create({ data: { tenantId: other, name: "foreign" } });

    const won = await lead(await company("job"), { status: "won", outcome: "won" });
    const work = (o: object) => db.work.create({ data: { tenantId, leadId: won.id, companyId: id.job, title: "IT", kind: "service", netAmount: 1000, acceptedAt: days(-30), acceptedVia: "before", ...o } });
    await work({ doneAt: days(-9), invoicedAt: days(-8), paymentDue: days(-3), nextDue: days(-3) });
    await work({ doneAt: days(-9), invoicedAt: days(-8), paidAt: days(-1) });
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  it("never contacted counts from the same calls and mails as the last contact of Sales", async () => {
    const { resolveCompanyWhere } = await import("@/lib/companies/resolve"), { lastContacts } = await import("./last-contact"), { loadLeadRows } = await import("../leads/table/load");
    const never = await db.company.findMany({ where: await resolveCompanyWhere({ neverContacted: true }, tenantId), select: { name: true }, orderBy: { name: "asc" } });
    expect(never.map((c) => c.name)).toEqual(["job", "nobody"]);
    const last = await lastContacts(tenantId, Object.values(id));
    expect([...last.keys()].sort()).toEqual([id.own, id.lead, id.person, id.old].sort());
    for (const r of (await loadLeadRows(tenantId)).rows) if (r.lastContact) expect(last.get(id[r.name])).toEqual(r.lastContact);
    expect(last.get(id.person)).toEqual(days(-4));
  });

  it("the next step is the soonest of an opportunity, an own task and a running job", async () => {
    const { companySteps } = await import("./load-steps");
    const steps = await companySteps(tenantId, Object.values(id), now);
    expect([...steps.keys()].sort()).toEqual([id.nobody, id.job].sort());
    expect(steps.get(id.job)).toMatchObject({ title: "Check the payment" });
    expect(steps.get(id.nobody)).toMatchObject({ title: "First call" });
  });

  it("a saved view with a part of the band on is the same companies as the audience of a campaign", async () => {
    const { audienceWhere, listAudience } = await import("@/lib/marketing/audience-query");
    const names = async (filters: object) => (await listAudience(await audienceWhere(filters, tenantId))).map((c) => c.name);
    expect(await names({ step: "late" })).toEqual(["job", "nobody"]);
    expect(await names({ step: "late", search: "nob" })).toEqual(["nobody"]);
    expect(await names({ step: "none" })).toEqual(["lead", "old", "own", "person"]);
    expect(await names({ step: "later" })).toEqual([]);
    expect(await names({})).toHaveLength(6);
  });
});
