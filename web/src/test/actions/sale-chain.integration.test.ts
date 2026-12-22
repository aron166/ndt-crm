// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** One sale from the first call to payment, through the real server actions. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Lánc";
const DAY = 86_400_000;

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => {
    const { userId } = await getActor();
    return userId == null ? { error: "NOT_A_CRM_USER" } : { tenantId, userId, actor: "user" as const };
  },
  getActor,
}));

// No mail, and nothing else, may leave from here: the provider is called with fetch.
const network = vi.fn(() => { throw new Error("network call in a test"); });
vi.stubGlobal("fetch", network);

describe.skipIf(!enabled)("the sale chain (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let leads: typeof import("@/app/actions/leads");
  let offers: typeof import("@/app/actions/offers");
  let documents: typeof import("@/app/actions/documents");
  let outreach: typeof import("@/app/actions/outreach");
  let visitBooked: (typeof import("@/lib/leads/service"))["visitBooked"];
  let userId: number, companyId: number, contactId: number, settings: unknown;

  async function clean() {
    const own = { company: { name: { startsWith: MARK } } };
    const lead = { lead: own };
    await db.leadDocument.deleteMany({ where: lead });
    await db.quote.deleteMany({ where: own });
    await db.task.deleteMany({ where: own });
    await db.interaction.deleteMany({ where: own });
    await db.leadStatusHistory.deleteMany({ where: lead });
    await db.lead.deleteMany({ where: own });
    await db.deal.deleteMany({ where: own });
    await db.contact.deleteMany({ where: own });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.user.deleteMany({ where: { email: "it-lanc@example.test" } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    leads = await import("@/app/actions/leads");
    offers = await import("@/app/actions/offers");
    documents = await import("@/app/actions/documents");
    outreach = await import("@/app/actions/outreach");
    ({ visitBooked } = await import("@/lib/leads/service"));
    const t = await db.tenant.findUniqueOrThrow({ where: { id: 1 }, select: { settings: true } });
    settings = t.settings;
    const issuer = { legalName: "Minta Kft.", brand: "Minta", address: "Győr", taxNumber: "1", companyRegNo: "1" };
    await db.tenant.update({ where: { id: 1 }, data: { settings: { ...((settings ?? {}) as object), offers: { issuer } } } });
    if (!(await db.pipeline.findFirst({ where: { tenantId: 1, isArchived: false, stages: { some: {} } } }))) {
      await db.pipeline.create({ data: { tenantId: 1, name: MARK, position: 0, stages: { create: { name: "Új", color: "#000000", position: 0, probability: 10 } } } });
    }
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: "it-lanc@example.test", passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.` } })).id;
    const person = await db.person.create({ data: { tenantId: 1, firstName: "Anna", lastName: MARK } });
    contactId = (await db.contact.create({ data: { tenantId: 1, companyId, personId: person.id, phone: "+36300000001" } })).id;
  });
  afterEach(() => expect(network).not.toHaveBeenCalled());
  afterAll(async () => {
    vi.unstubAllGlobals();
    await clean();
    await db.tenant.update({ where: { id: 1 }, data: { settings: settings as object } });
    await db.$disconnect();
  });

  const make = (data: { status: string; nextDue?: Date | null; nextAction?: string; attempts?: number; offerType?: string }) =>
    db.lead.create({ data: { tenantId: 1, companyId, contactId, assignedToId: userId, subject: MARK, statusEnteredAt: new Date(), nextAction: "Első hívás", nextDue: new Date(), ...data } });
  const get = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
  const quote = async (leadId: number) => (await db.quote.findFirst({ where: { leadId }, orderBy: { id: "desc" } }))!;
  const openTasks = (leadId: number) => db.task.findMany({ where: { leadId, status: "created" }, orderBy: { id: "asc" } });
  const draft = async (leadId: number, input: Parameters<typeof offers.createLeadOfferAction>[1] = { template: "demo" }) => {
    expect(await offers.createLeadOfferAction(leadId, input)).toMatchObject({ success: true, hasPlaceholders: false });
    return quote(leadId);
  };

  it("first call to payment, without leaving the lead page's own actions", async () => {
    const { id } = await make({ status: "new" });
    // 1. The call: they want an offer.
    expect(await leads.logLeadCall(id, { outcome: "wants_offer", note: "Hat helyen kell mérni" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "qualified", offerType: "service", nextAction: "Ajánlat összeállítása és kiküldése" });
    // 2. The offer: one typed price is enough.
    const q = await draft(id, { template: "big_service", netHuf: 480_000 });
    expect(Number(q.netAmount)).toBe(480_000);
    expect(q.status).toBe("draft");
    // 3. Handed over outside the CRM.
    expect(await offers.markLeadOfferSentAction(q.id)).toMatchObject({ success: true });
    expect(await quote(id)).toMatchObject({ status: "sent" });
    expect(await get(id)).toMatchObject({ status: "offer_sent" });
    // 4. Accepted on the phone.
    expect(await leads.logLeadCall(id, { outcome: "offer_accepted", note: "Mehet" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "ordered" });
    expect(await quote(id)).toMatchObject({ status: "accepted" });
    expect(await db.leadDocument.count({ where: { leadId: id, kind: "order" } })).toBe(1);
    // 5. Visit booked: the next step is the visit, the scheduling call is done.
    const at = new Date(Date.now() + 5 * DAY);
    await visitBooked(id, 1, at);
    expect(await get(id)).toMatchObject({ nextAction: "Helyszíni munka", nextDue: at });
    expect((await openTasks(id)).some((t) => t.type === "call")).toBe(false);
    // 6. Signed on site.
    const signature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    expect(await documents.signOffLeadAction(id, { signerName: "Kiss Anna", signature, doneScope: "Hat hely kész" })).toMatchObject({ success: true });
    // 7. Invoice out: waiting for the money.
    expect(await documents.markLeadInvoicedAction(id)).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "ordered", nextAction: "Fizetés ellenőrzése" });
    expect((await openTasks(id)).some((t) => t.title.startsWith("Számla kiállítása"))).toBe(false);
    // 8. Paid.
    expect(await leads.moveLead(id, "won", { event: "order_won" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "won", outcome: "won", nextAction: null });
    expect((await openTasks(id)).map((t) => t.title)).toEqual([expect.stringContaining("Átadás")]);
  });

  it("'Minősítve' works on a web lead that has no offer type", async () => {
    const { id } = await make({ status: "contacting" });
    expect(await leads.moveLead(id, "qualified", { event: "call_qualified" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "qualified", offerType: "service" });
  });

  it("a call with a parked lead that wants an offer moves it on", async () => {
    const { id } = await make({ status: "recall", nextDue: new Date(Date.now() + 40 * DAY) });
    await leads.logLeadCall(id, { outcome: "wants_offer", note: "Most kéri" });
    expect(await get(id)).toMatchObject({ status: "qualified" });
  });

  it.each(["contacting", "qualified", "recall"])("won from %s is won everywhere: stage, history, tasks", async (status) => {
    const { id } = await make({ status });
    await db.task.create({ data: { tenantId: 1, companyId, leadId: id, title: "Lead megkeresése", type: "call", status: "created", dueDate: new Date() } });
    expect(await leads.setLeadOutcomeAction(id, "won")).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "won", outcome: "won", nextAction: null, nextDue: null });
    expect(await db.leadStatusHistory.count({ where: { leadId: id, fromStatus: status, toStatus: "won" } })).toBe(1);
    expect((await openTasks(id)).map((t) => t.title)).toEqual([expect.stringContaining("Átadás")]);
  });

  it("'Ajánlat kiküldve' is refused by hand while no offer went out, whatever asks for it", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    expect(await leads.moveLead(id, "offer_sent", { event: "offer_sent" })).toHaveProperty("error"); // no offer at all
    const q = await draft(id);
    expect(await leads.moveLead(id, "offer_sent", { event: "offer_sent" })).toHaveProperty("error"); // only a draft
    expect(await get(id)).toMatchObject({ status: "qualified" });
    expect(await quote(id)).toMatchObject({ status: "draft", sentAt: null });
    expect(await offers.markLeadOfferSentAction(q.id)).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "offer_sent" });
  });

  it("a lead moved to ordered by hand accepts its newest sent offer and makes the order document", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const older = await draft(id);
    const newer = await draft(id);
    await offers.markLeadOfferSentAction(newer.id);
    expect(await leads.moveLead(id, "ordered", { event: "offer_accepted" })).toMatchObject({ success: true });
    expect(await quote(id)).toMatchObject({ id: newer.id, status: "accepted" });
    expect(await db.quote.findUniqueOrThrow({ where: { id: older.id } })).toMatchObject({ status: "draft" });
    expect(await db.leadDocument.count({ where: { leadId: id, kind: "order", quoteId: newer.id } })).toBe(1);
  });

  it("an offer with a missing price cannot be marked as sent", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    expect(await offers.createLeadOfferAction(id, { template: "big_service", areaM2: 40 })).toMatchObject({ hasPlaceholders: true });
    expect(await offers.markLeadOfferSentAction((await quote(id)).id)).toHaveProperty("error");
    expect(await get(id)).toMatchObject({ status: "qualified" });
  });

  it.each(["recall", "qualified"])("an unanswered call from the lead page keeps the callback of a lead in %s", async (status) => {
    const { id } = await make({ status, nextDue: null });
    const cb = await db.task.create({ data: { tenantId: 1, companyId, leadId: id, title: "Ütemezett hívás", type: "call", status: "created", dueDate: new Date(), setMembership: ["callback"] } });
    await leads.logLeadCall(id, { outcome: "no_answer", note: "Nem vette fel" });
    expect(await db.task.findUniqueOrThrow({ where: { id: cb.id } })).toMatchObject({ status: "created" });
    expect((await get(id)).nextDue).not.toBeNull();
  });

  it.each(["new", "contacting"])("an unanswered call logged on the company counts as an attempt on its open lead in %s", async (status) => {
    const { id } = await make({ status, attempts: 2 });
    await outreach.recordCall({ companyId, outcome: "no_answer" });
    expect(await get(id)).toMatchObject({ attempts: 3, status });
  });
});
