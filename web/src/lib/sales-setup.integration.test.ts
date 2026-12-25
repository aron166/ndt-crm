// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What a business sets for itself, on a real database: its deadlines count in the real moves, an offer waits for what it wants to know,
 * and its own fields keep every other thing in custom_fields. Skipped unless CONTENT_IT_DATABASE_URL is local.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const DAY = 86_400_000;
const KEPT = { offers: { issuer: { legalName: "Minta Zrt.", address: "Győr", taxNumber: "1", companyRegNo: "2", bankAccount: "3", brand: "Minta", email: "a@x.test", phone: "+361" } } };
let current = 0, me = 0, admin = true;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => current }));
vi.mock("@/lib/actor", () => ({
  getActor: async () => ({ userId: me }), userLeadCtx: async (tenantId: number) => ({ tenantId, userId: me, actor: "user" }),
  requireCrmUser: async () => null, requirePermission: async () => (admin ? null : "Your role cannot change settings. Ask an admin."),
}));

describe.skipIf(!enabled)("the setup of a business (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let act: typeof import("@/app/actions/sales-setup");
  let setup: typeof import("./sales-setup");
  let offers: typeof import("@/lib/offers/service");
  let tenantId: number, other: number, leadId: number, companyId: number;
  const RULES = { firstCallHours: 2, offerDays: 3, followUpDays: [4, 9], paymentDays: 30, deciderBeforeOffer: false };

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    act = await import("@/app/actions/sales-setup");
    setup = await import("./sales-setup");
    offers = await import("@/lib/offers/service");
    const at = Date.now();
    other = (await db.tenant.create({ data: { name: "IT Masik", slug: `it-setup-b-${at}` } })).id;
  });
  beforeEach(async () => {
    admin = true;
    const at = `${Date.now()}-${Math.random()}`;
    tenantId = current = (await db.tenant.create({ data: { name: "IT Beallitas", slug: `it-setup-${at}`, settings: KEPT } })).id;
    me = (await db.user.create({ data: { name: "IT Setup", email: `it-setup-${at}@x.test`, passwordHash: "x", tenantId } })).id;
    companyId = (await db.company.create({ data: { tenantId, name: "Minta Kft." } })).id;
    leadId = (await db.lead.create({
      data: { tenantId, companyId, assignedToId: me, subject: "Slab", status: "qualified", statusEnteredAt: new Date(), nextAction: "Offer", nextDue: new Date(), customFields: { utm_source: "google" } },
    })).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  const ctx = () => ({ tenantId, userId: me, actor: "user" as const });
  const offer = (template: "big_service" | "demo" = "big_service") => offers.createLeadOffer(leadId, { template, netHuf: 100_000 }, ctx());

  it("its own follow-up days start when an offer goes out, and no other setting is lost", async () => {
    expect(await act.saveSalesRules(RULES)).toEqual({ success: true });
    expect((await db.tenant.findUnique({ where: { id: tenantId } }))?.settings).toEqual({ ...KEPT, salesRules: RULES });
    const q = await offer();
    if (!("quoteId" in q)) throw new Error(JSON.stringify(q));
    const before = Date.now();
    expect(await offers.markLeadOfferSent(q.quoteId, ctx())).toHaveProperty("success", true);
    const calls = await db.task.findMany({ where: { tenantId, leadId, type: "call" }, orderBy: { dueDate: "asc" } });
    expect(calls.map((c) => Math.round((c.dueDate!.getTime() - before) / DAY))).toEqual([4, 9]);
    expect(Math.round(((await db.lead.findUnique({ where: { id: leadId } }))!.nextDue!.getTime() - before) / DAY)).toBe(4);
  });

  it("an offer waits for what it wants to know; a demo does not", async () => {
    await act.saveSalesRules({ ...RULES, deciderBeforeOffer: true });
    await act.saveOwnField("opportunity", { label: "Thickness", type: "number", beforeOffer: true });
    await act.saveOwnField("company", { label: "Payment terms", type: "choice", options: ["8 days", "30 days"], beforeOffer: true });
    expect(await offer()).toEqual({ error: "Before an offer, fill in: Thickness, Payment terms (company), who decides" });
    expect(await db.quote.count({ where: { tenantId } })).toBe(0);
    expect(await offer("demo")).toHaveProperty("quoteId");
    expect(await act.saveOwnValuesAction("opportunity", leadId, { thickness: "20,5" })).toEqual({ success: true });
    expect(await act.saveOwnValuesAction("company", companyId, { payment_terms: "30 days" })).toEqual({ success: true });
    const person = await db.person.create({ data: { tenantId, firstName: "Anna", lastName: "Teszt" } });
    await db.opportunityPerson.create({ data: { tenantId, leadId, personId: person.id, roles: ["decides"] } });
    expect(await offer()).toHaveProperty("quoteId");
  });

  it("two people fill in two fields at once and both stay, next to what an app wrote", async () => {
    await act.saveOwnField("opportunity", { label: "Site", type: "text" });
    await act.saveOwnField("opportunity", { label: "Access", type: "yes_no" });
    await Promise.all([act.saveOwnValuesAction("opportunity", leadId, { site: "Győr" }), act.saveOwnValuesAction("opportunity", leadId, { access: "yes" })]);
    const read = async () => (await db.lead.findUnique({ where: { id: leadId } }))?.customFields;
    expect(await read()).toEqual({ utm_source: "google", own: { site: "Győr", access: "yes" } });
    await act.saveOwnValuesAction("opportunity", leadId, { site: "" });
    expect(await read()).toEqual({ utm_source: "google", own: { access: "yes" } });
  });

  it("two admins add two fields at once and both stay", async () => {
    await Promise.all(["A", "B", "C", "D"].map((label) => act.saveOwnField("company", { label, type: "text" })));
    expect((await setup.ownFields(tenantId)).company.map((x) => x.label).sort()).toEqual(["A", "B", "C", "D"]);
    expect((await db.tenant.findUnique({ where: { id: tenantId } }))?.settings).toMatchObject(KEPT);
  });

  it("the company named in the offer form has to pass the same rules", async () => {
    await act.saveSalesRules({ ...RULES, deciderBeforeOffer: true });
    await act.saveOwnField("company", { label: "Payment terms", type: "text", beforeOffer: true });
    const anna = await db.person.create({ data: { tenantId, firstName: "Anna", lastName: "Teszt" } });
    await db.lead.update({ where: { id: leadId }, data: { companyId: null } });
    await db.opportunityPerson.create({ data: { tenantId, leadId, personId: anna.id, isMain: true, roles: ["asked"] } });
    const name = (o: object) => offers.createLeadOffer(leadId, { template: "big_service", netHuf: 100_000, companyName: "Minta Kft.", ...o }, ctx());
    const wanted = { error: expect.stringContaining("Payment terms (company), who decides") };
    expect(await name({ companyId })).toEqual(wanted);
    expect(await name({ newCompany: true })).toEqual(wanted);
    expect(await db.company.count({ where: { tenantId } })).toBe(1);
    expect(await db.quote.count({ where: { tenantId } })).toBe(0);
    await act.saveOwnValuesAction("company", companyId, { payment_terms: "30" });
    await db.opportunityPerson.updateMany({ where: { leadId }, data: { roles: ["asked", "decides"] } });
    expect(await name({ companyId })).toHaveProperty("quoteId");
  });

  it("an own field called Status is not a move of the opportunity", async () => {
    const { audit } = await import("@/lib/audit");
    await act.saveOwnField("opportunity", { label: "Status", type: "text" });
    vi.mocked(audit).mockClear();
    await act.saveOwnValuesAction("opportunity", leadId, { status: "urgent" });
    expect(vi.mocked(audit).mock.calls[0].slice(0, 5)).toEqual(["lead", leadId, "update", { own: { status: null } }, { own: { status: "urgent" } }]);
  });

  it("a removed field keeps what was written and finds it again", async () => {
    await act.saveOwnField("company", { label: "Supplier no.", type: "text" });
    await act.saveOwnValuesAction("company", companyId, { supplier_no: "A-17" });
    await act.removeOwnField("company", "supplier_no");
    expect((await setup.ownFields(tenantId)).company).toEqual([]);
    expect(await act.saveOwnValuesAction("company", companyId, { supplier_no: "B" })).toHaveProperty("error");
    await act.saveOwnField("company", { label: "Supplier no.", type: "text" });
    expect((await db.company.findUnique({ where: { id: companyId } }))?.customFields).toEqual({ own: { supplier_no: "A-17" } });
  });

  it("only who may change settings changes them, and nobody writes into another business", async () => {
    await act.saveOwnField("company", { label: "Note", type: "text" });
    admin = false;
    expect(await act.saveSalesRules(RULES)).toEqual({ error: "Your role cannot change settings. Ask an admin." });
    expect(await act.saveOwnField("company", { label: "X", type: "text" })).toHaveProperty("error");
    expect(await act.removeOwnField("company", "note")).toHaveProperty("error");
    expect((await setup.ownFields(tenantId)).company).toHaveLength(1);
    const theirs = await db.company.create({ data: { tenantId: other, name: "Theirs" } });
    expect(await act.saveOwnValuesAction("company", theirs.id, { note: "mine" })).toEqual({ error: "Company not found" });
    expect((await db.company.findUnique({ where: { id: theirs.id } }))?.customFields).toBeNull();
  });
});
