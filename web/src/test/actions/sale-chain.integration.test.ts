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
vi.mock("@/app/actions/audit", () => ({ getEntityHistory: async () => [] })); // reads the session cookie; the page only lists it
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
  let nextMoves: (typeof import("@/lib/leads/next-move"))["nextMoves"];
  let leadPage: (typeof import("@/app/(app)/leads/[id]/page"))["default"];
  let changeLeadStatus: (typeof import("@/lib/leads/service"))["changeLeadStatus"];
  let createBooking: (typeof import("@/lib/booking/route-service"))["createBooking"];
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
    await db.lead.deleteMany({ where: { subject: MARK } }); // one test leaves its lead without a company
    await db.equipment.deleteMany({ where: { name: MARK } });
    await db.deal.deleteMany({ where: own });
    await db.contact.deleteMany({ where: own });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.user.deleteMany({ where: { email: { in: ["it-lanc@example.test", "it-lanc-2@example.test"] } } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    leads = await import("@/app/actions/leads");
    offers = await import("@/app/actions/offers");
    documents = await import("@/app/actions/documents");
    outreach = await import("@/app/actions/outreach");
    ({ visitBooked, changeLeadStatus } = await import("@/lib/leads/service"));
    ({ nextMoves } = await import("@/lib/leads/next-move"));
    ({ createBooking } = await import("@/lib/booking/route-service"));
    leadPage = (await import("@/app/(app)/leads/[id]/page")).default;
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

  const make = (data: { status: string; nextDue?: Date | null; nextAction?: string; attempts?: number; offerType?: string; intent?: string; assignedToId?: number | null }) =>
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
    await visitBooked(id, 1, at, "job");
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

  it("an offer whose sending died is offered again and can be marked as sent; one still being sent cannot", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await draft(id);
    const { loadDeal } = await import("@/lib/leads/deal");
    const facts = async () => loadDeal(1, await get(id));
    await db.quote.update({ where: { id: q.id }, data: { status: "sending" } });
    expect((await facts()).draft).toBeNull();
    expect(await offers.markLeadOfferSentAction(q.id)).toHaveProperty("error");
    await db.quote.update({ where: { id: q.id }, data: { updatedAt: new Date(Date.now() - 11 * 60_000) } });
    expect((await facts()).draft).toMatchObject({ id: q.id });
    expect(await offers.markLeadOfferSentAction(q.id)).toMatchObject({ success: true });
    expect(await quote(id)).toMatchObject({ status: "sent" });
    expect(await get(id)).toMatchObject({ status: "offer_sent" });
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

  /** The buttons the lead page really shows: the page reads the facts, next-move picks from them. */
  const buttons = async (id: number) => {
    const page = (await leadPage({ params: Promise.resolve({ id: String(id) }) })) as { props: { children: { props: Record<string, unknown> } } };
    const { deal, lead } = page.props.children.props as { deal: object; lead: { status: string } };
    const m = nextMoves(lead.status, { hasPhone: true, hasEmail: false, ...deal } as Parameters<typeof nextMoves>[1]);
    return [m.main, ...m.quiet, ...(m.more ?? [])].map((x) => x?.label);
  };
  const docs = (leadId: number, kind: string) => db.leadDocument.count({ where: { leadId, kind } });
  const sent = async (id: number, input?: Parameters<typeof draft>[1]) => {
    const q = await draft(id, input);
    expect(await offers.markLeadOfferSentAction(q.id)).toMatchObject({ success: true });
    return q;
  };
  const state = async (quoteId: number) => (await db.quote.findUniqueOrThrow({ where: { id: quoteId } })).status;
  const signature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const sign = (id: number) => documents.signOffLeadAction(id, { signerName: "Kiss Anna", signature, doneScope: "Kész" });
  const visit = (leadId: number, bookingKind: string) => db.task.create({
    data: { tenantId: 1, companyId, leadId, title: "Alkalom", type: "meeting", status: "created", bookingKind, startsAt: new Date(Date.now() + 9 * DAY), dueDate: new Date(Date.now() + 9 * DAY) },
  });

  it("two accepts at the same time: both succeed, one order, the offer stays accepted", async () => {
    for (let i = 0; i < 5; i++) {
      const { id } = await make({ status: "qualified", offerType: "service" });
      const q = await sent(id);
      const both = await Promise.all([offers.acceptLeadOfferAction(q.id), offers.acceptLeadOfferAction(q.id)]);
      expect(both).toEqual([{ success: true }, { success: true }]);
      expect(await state(q.id)).toBe("accepted");
      expect(await get(id)).toMatchObject({ status: "ordered" });
      expect(await docs(id, "order")).toBe(1);
    }
  });

  it("a revised offer from offer_sent: made, sent, and it is the one accepted", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const v1 = await sent(id, { template: "big_service", netHuf: 480_000 });
    expect(await buttons(id)).toContain("New offer");
    const v2 = await draft(id, { template: "big_service", netHuf: 390_000 });
    expect((await buttons(id)).slice(0, 2)).toEqual(["I sent it", "Call"]);
    expect(await offers.markLeadOfferSentAction(v2.id)).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "offer_sent", nextAction: "Ajánlat utánkövetés" });
    // The page was drawn before the new one went out: the old amount is not accepted behind their back.
    expect(await offers.acceptLeadOfferAction(v1.id)).toHaveProperty("error");
    expect(await get(id)).toMatchObject({ status: "offer_sent" });
    expect(await offers.acceptLeadOfferAction(v2.id)).toEqual({ success: true });
    expect([await state(v1.id), await state(v2.id)]).toEqual(["sent", "accepted"]);
  });

  it.each([["move", "offer_sent"], ["call", "offer_sent"], ["move", "demo_done"]])("with only a draft a %s from %s does not order the lead", async (how, status) => {
    const { id } = await make({ status, offerType: "service" });
    await db.quote.create({ data: { tenantId: 1, companyId, leadId: id, title: MARK, quoteNumber: `IT-${id}`, status: "draft", template: "demo" } });
    const r = how === "move" ? await leads.moveLead(id, "ordered", { event: status === "demo_done" ? "order_placed" : "offer_accepted" })
      : await leads.logLeadCall(id, { outcome: "offer_accepted", note: "Mehet" });
    expect(r).toHaveProperty("error");
    expect(await get(id)).toMatchObject({ status });
    expect(await buttons(id)).not.toContain("Accepted");
  });

  it.each(["demo_booked", "demo_done"])("an offer can be made and sent in %s, and accepted after the demo", async (status) => {
    const { id } = await make({ status, offerType: "service" });
    const q = await sent(id);
    expect(await get(id)).toMatchObject({ status });
    if (status === "demo_booked") expect(await leads.moveLead(id, "demo_done", { event: "demo_delivered" })).toMatchObject({ success: true });
    expect(await offers.acceptLeadOfferAction(q.id)).toEqual({ success: true });
    expect(await get(id)).toMatchObject({ status: "ordered" });
    expect(await docs(id, "order")).toBe(1);
  });

  it.each([
    ["rental", { template: "rental" as const, netHuf: 900_000, months: 3 }],
    ["purchase", { template: "purchase" as const, netHuf: 9_000_000 }],
  ])("a %s from offer to paid: no visit, no sheet, and a postponed call does not forget the invoice", async (type, input) => {
    const { id } = await make({ status: "contacting", intent: type });
    expect(await leads.moveLead(id, "qualified", { event: "call_qualified" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ offerType: type });
    const q = await sent(id, input);
    expect(await offers.acceptLeadOfferAction(q.id)).toEqual({ success: true });
    expect((await buttons(id))[0]).toBe("Invoice sent");
    expect(await documents.markLeadInvoicedAction(id)).toMatchObject({ success: true });
    await db.lead.update({ where: { id }, data: { nextAction: "Ütemezett hívás", nextDue: new Date(Date.now() + 7 * DAY) } });
    expect((await buttons(id))[0]).toBe("Paid, close it");
    expect(await leads.moveLead(id, "won", { event: "order_won" })).toMatchObject({ success: true });
    const won = await get(id);
    expect(await db.deal.findUniqueOrThrow({ where: { id: won.convertedDealId! } })).toMatchObject({ customFields: expect.objectContaining({ offerType: type }) });
  });

  it("a second order on one lead starts clean: its own offer, order, sheet and invoice", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const first = await sent(id, { template: "big_service", netHuf: 480_000 });
    await offers.acceptLeadOfferAction(first.id);
    expect(await sign(id)).toMatchObject({ success: true });
    await documents.markLeadInvoicedAction(id);
    // The customer writes again: the lead is back at the calls.
    expect(await leads.moveLead(id, "contacting", { event: "inbound_received" })).toMatchObject({ success: true });
    expect((await buttons(id))[0]).toBe("Call");
    const second = await sent(id, { template: "big_service", netHuf: 610_000 });
    expect(await offers.acceptLeadOfferAction(second.id)).toEqual({ success: true });
    expect([await state(first.id), await state(second.id)]).toEqual(["accepted", "accepted"]);
    expect(await docs(id, "order")).toBe(2);
    expect((await buttons(id))[0]).toBe("Book a time");
    expect(await sign(id)).toMatchObject({ success: true });
    expect(await docs(id, "completion")).toBe(2);
    expect((await buttons(id))[0]).toBe("Invoice sent");
  });

  it.each(["contacting", "qualified"])("an offer marked as sent elsewhere can still move its ownerless lead on from %s", async (status) => {
    const { id } = await make({ status, assignedToId: null, offerType: "service" });
    const q = await draft(id);
    await db.quote.update({ where: { id: q.id }, data: { status: "sent", sentAt: new Date() } }); // what the Ajánlatok page does
    expect((await buttons(id))[0]).toBe("The offer already went out");
    expect(await offers.markLeadOfferSentAction(q.id)).toEqual({ success: true });
    expect(await get(id)).toMatchObject({ status: "offer_sent", assignedToId: userId });
  });

  it("'Nyert' by hand accepts the offer and makes the order document", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    expect(await leads.setLeadOutcomeAction(id, "won")).toMatchObject({ success: true });
    expect(await state(q.id)).toBe("accepted");
    expect(await docs(id, "order")).toBe(1);
  });

  it("the shared stage change makes the order document, whoever calls it, and says when it could not", async () => {
    const ctx = { tenantId: 1, userId, actor: "user" as const };
    const a = await make({ status: "qualified", offerType: "service" });
    await sent(a.id);
    expect(await changeLeadStatus(a.id, "ordered", ctx, { event: "offer_accepted" })).toEqual({ success: true, changed: true });
    expect(await docs(a.id, "order")).toBe(1);
    const b = await make({ status: "offer_sent", offerType: "service" }); // from before offers were kept here
    expect(await leads.moveLead(b.id, "ordered", { event: "offer_accepted" })).toMatchObject({ success: true, warning: expect.stringContaining("order form") });
  });

  it("a demo is not the job's visit", async () => {
    const { id } = await make({ status: "ordered", offerType: "service" });
    await visit(id, "single_machine_demo");
    expect((await buttons(id))[0]).toBe("Book a time");
    await visit(id, "job");
    expect((await buttons(id))[0]).toBe("Job done, get signature");
  });

  it("'Új időpont' moves the visit: the old one is cancelled and frees the machine", async () => {
    const { id } = await make({ status: "ordered", offerType: "service" });
    const town = await db.huSettlement.findFirstOrThrow({ where: { name: "Győr" } });
    const machine = await db.equipment.create({ data: { tenantId: 1, name: MARK, bookable: true, baseSettlementId: town.id } });
    const day = new Date(Date.now() + 20 * DAY); while ([0, 6].includes(day.getUTCDay())) day.setTime(day.getTime() + DAY);
    const at = (h: number) => new Date(`${day.toISOString().slice(0, 10)}T${String(h).padStart(2, "0")}:00:00Z`);
    const book = (h: number, replaceTaskId?: number) => createBooking({ tenantId: 1, userId } as Parameters<typeof createBooking>[0], {
      leadId: id, settlementId: town.id, siteSource: "stated", kind: "job", startsAt: at(h).toISOString(), machineId: machine.id, ...(replaceTaskId ? { replaceTaskId } : {}),
    });
    const one = await book(9);
    expect(one).toMatchObject({ success: true });
    const two = await book(10, (one as { taskId: number }).taskId);
    expect(two).toMatchObject({ success: true });
    const open = await db.task.findMany({ where: { leadId: id, type: "meeting", status: "created" } });
    expect(open.map((t) => t.id)).toEqual([(two as { taskId: number }).taskId]);
    expect((await get(id)).nextDue).toEqual(at(10));
  });

  const OWED = "Ajánlat összeállítása és kiküldése";
  it.each(["offer_sent", "demo_done"])("'Új ajánlatot kér' in %s: the offer is owed until it goes out, then its own follow-ups start", async (status) => {
    const { id } = await make({ status, offerType: "service", nextAction: "Ajánlat utánkövetés" });
    for (const days of [5, 10]) await db.task.create({ data: { tenantId: 1, companyId, leadId: id, title: `Régi utánkövetés ${days}`, type: "call", status: "created", dueDate: new Date(Date.now() + days * DAY), setMembership: ["w2_lifecycle"] } });
    expect(await leads.logLeadCall(id, { outcome: "wants_offer", note: "Kisebb területre is" })).toMatchObject({ success: true });
    const owed = await get(id);
    expect(owed).toMatchObject({ status, nextAction: OWED });
    expect(owed.nextDue!.getTime()).toBeGreaterThan(Date.now());
    expect((await openTasks(id)).map((t) => t.title.split(": ")[0])).toEqual([OWED]);
    await leads.logLeadCall(id, { outcome: "wants_offer", note: "Még egyszer" });
    expect(await openTasks(id)).toHaveLength(1);
    await sent(id);
    expect(await get(id)).toMatchObject({ status, nextAction: "Ajánlat utánkövetés" });
    expect((await openTasks(id)).map((t) => t.title.split(": ")[0])).toEqual([2, 5, 10].map((d) => `Ajánlat utánkövetés (${d}. nap)`));
  });

  it("before a demo an owed offer is a task, and the demo stays the next step", async () => {
    const at = new Date(Date.now() + 5 * DAY);
    const { id } = await make({ status: "demo_booked", offerType: "service", nextAction: "Demó", nextDue: at });
    await leads.logLeadCall(id, { outcome: "wants_offer", note: "Írásban is kéri" });
    expect(await get(id)).toMatchObject({ nextAction: "Demó", nextDue: at });
    expect((await openTasks(id)).map((t) => t.title.split(": ")[0])).toEqual([OWED]);
    await sent(id);
    expect(await get(id)).toMatchObject({ nextAction: "Demó", nextDue: at });
    expect(await openTasks(id)).toEqual([]);
  });

  it.each(["contacting", "qualified", "recall", "offer_sent", "demo_done"])("a visit booked in %s is the next step", async (status) => {
    const { id } = await make({ status, nextDue: new Date(Date.now() - DAY) });
    if (status === "recall") await db.lead.update({ where: { id }, data: { recallDate: new Date(Date.now() - DAY), recallReason: "unreachable" } });
    const at = new Date(Date.now() + 5 * DAY);
    await visitBooked(id, 1, at, "single_machine_demo");
    expect(await get(id)).toMatchObject({ status, nextAction: "Demó", nextDue: at, ...(status === "recall" ? { recallDate: at, recallReason: "timing" } : { recallDate: null }) });
  });

  it("a visit of the other kind does not take over, and a closed lead gets no date", async () => {
    const due = new Date(Date.now() + DAY);
    const at = new Date(Date.now() + 5 * DAY);
    for (const [status, kind] of [["ordered", "single_machine_demo"], ["demo_booked", "job"]]) {
      const { id } = await make({ status, nextDue: due });
      await visitBooked(id, 1, at, kind);
      expect(await get(id), status).toMatchObject({ nextDue: due });
    }
    const { id } = await make({ status: "lost", nextDue: null });
    await db.lead.update({ where: { id }, data: { outcome: "lost" } });
    await visitBooked(id, 1, at, "job");
    expect((await get(id)).nextDue).toBeNull();
  });

  const agreedCall = (leadId: number, dueDate: Date) =>
    db.task.create({ data: { tenantId: 1, companyId, leadId, assignedToId: userId, title: "Ütemezett hívás: Teszt", type: "call", status: "created", dueDate, setMembership: ["callback"] } });
  const booked = (leadId: number, startsAt: Date) =>
    db.task.create({ data: { tenantId: 1, companyId, leadId, assignedToId: userId, title: "Demó: Teszt", type: "meeting", status: "created", dueDate: startsAt, startsAt, bookingKind: "single_machine_demo" } });

  it.each(["contacting", "qualified", "offer_sent"])("a call agreed for tomorrow is not replaced by the later follow-up of an offer sent from %s", async (status) => {
    const { id } = await make({ status, offerType: "service" });
    const tomorrow = new Date(Date.now() + DAY);
    const call = await agreedCall(id, tomorrow);
    await sent(id);
    expect(await get(id)).toMatchObject({ status: "offer_sent", nextAction: "Ütemezett hívás", nextDue: tomorrow });
    expect(await db.task.findUniqueOrThrow({ where: { id: call.id } })).toMatchObject({ status: "created", dueDate: tomorrow });
    expect((await openTasks(id)).filter((t) => t.title.startsWith("Ajánlat utánkövetés"))).toHaveLength(3);
  });

  it("a visit tomorrow is not replaced by the later follow-up of the offer either", async () => {
    const { id } = await make({ status: "offer_sent", offerType: "service" });
    const tomorrow = new Date(Date.now() + DAY);
    await booked(id, tomorrow);
    await sent(id);
    expect(await get(id)).toMatchObject({ nextAction: "Demó", nextDue: tomorrow });
  });

  it("a visit weeks ahead does not hide an offer that is owed, nor a call agreed before it", async () => {
    const { id } = await make({ status: "contacting" });
    await leads.logLeadCall(id, { outcome: "wants_offer", note: "Ajánlatot kér" });
    const owed = await get(id);
    const at = new Date(Date.now() + 14 * DAY);
    await booked(id, at);
    await visitBooked(id, 1, at, "single_machine_demo");
    expect(await get(id)).toMatchObject({ nextAction: OWED, nextDue: owed.nextDue });
    const parked = await make({ status: "recall", nextDue: new Date(Date.now() + DAY), nextAction: "Ütemezett hívás" });
    await db.lead.update({ where: { id: parked.id }, data: { recallDate: parked.nextDue, recallReason: "timing" } });
    await agreedCall(parked.id, parked.nextDue!);
    await visitBooked(parked.id, 1, at, "single_machine_demo");
    expect(await get(parked.id)).toMatchObject({ nextAction: "Ütemezett hívás", nextDue: parked.nextDue, recallDate: parked.nextDue });
  });

  it("an old call corrected to 'wants an offer' owes nothing when an offer went out since", async () => {
    const { id } = await make({ status: "offer_sent", offerType: "service", nextAction: "Ajánlat utánkövetés", nextDue: new Date(Date.now() + 2 * DAY) });
    const occurredAt = new Date(Date.now() - 3 * DAY);
    const old = await db.interaction.create({ data: { tenantId: 1, companyId, leadId: id, userId, type: "call", direction: "outbound", outcome: "no_answer", notes: "x", occurredAt } });
    const q = await draft(id);
    await db.quote.update({ where: { id: q.id }, data: { status: "sent", sentAt: new Date(Date.now() - DAY) } });
    const before = await get(id);
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const fix = (outcome: "wants_offer") => logLeadCallOutcome(id, { outcome, note: "Javítás", supersedesInteractionId: old.id }, { tenantId: 1, userId, actor: "user" });
    expect(await fix("wants_offer")).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ nextAction: before.nextAction, nextDue: before.nextDue });
    expect((await openTasks(id)).filter((t) => t.title.startsWith(OWED))).toEqual([]);
    // Nothing went out since: then it is owed.
    await db.quote.update({ where: { id: q.id }, data: { sentAt: new Date(Date.now() - 5 * DAY) } });
    expect(await fix("wants_offer")).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ nextAction: OWED });
  });

  it("when the lead cannot follow, the offer is not marked as sent and the second try does it all", async () => {
    const { id } = await make({ status: "offer_sent", offerType: "service" });
    await leads.logLeadCall(id, { outcome: "wants_offer", note: "Újat kér" });
    const q = await draft(id);
    await db.$executeRawUnsafe(`CREATE FUNCTION it_offer_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.lead_id = ${id} AND NEW.title LIKE 'Ajánlat utánkövetés%' THEN RAISE EXCEPTION 'refused by the test'; END IF; RETURN NEW; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER it_offer_refuse BEFORE INSERT ON tasks FOR EACH ROW EXECUTE FUNCTION it_offer_refuse()`);
    try { expect(await offers.markLeadOfferSentAction(q.id)).toHaveProperty("error"); }
    finally {
      await db.$executeRawUnsafe(`DROP TRIGGER it_offer_refuse ON tasks`);
      await db.$executeRawUnsafe(`DROP FUNCTION it_offer_refuse()`);
    }
    expect(await state(q.id)).toBe("draft");
    expect(await get(id)).toMatchObject({ nextAction: OWED });
    expect((await openTasks(id)).map((t) => t.title.split(": ")[0])).toEqual([OWED]);
    expect(await offers.markLeadOfferSentAction(q.id)).toEqual({ success: true });
    expect(await get(id)).toMatchObject({ nextAction: "Ajánlat utánkövetés" });
    expect((await openTasks(id)).map((t) => t.title.split(": ")[0])).toEqual([2, 5, 10].map((d) => `Ajánlat utánkövetés (${d}. nap)`));
  });

  it("the reason of a lost call is stored as it was tapped", async () => {
    const { id } = await make({ status: "contacting" });
    expect(await leads.logLeadCall(id, { outcome: "not_interested", note: "Drága", lostCode: "price", lostReason: "Drága" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "lost", lostReason: "price" });
  });

  it("the attempt counter goes on from the calls logged on the company", async () => {
    const { id } = await make({ status: "new" });
    await outreach.recordCall({ companyId, outcome: "no_answer" });
    await outreach.recordCall({ companyId, outcome: "no_answer" });
    await leads.logLeadCall(id, { outcome: "no_answer", note: "Nem vette fel" });
    expect(await get(id)).toMatchObject({ attempts: 3, status: "contacting" });
  });

  const LEAVE = new Date(Date.now() + 30 * DAY);
  it("a call on a lead nobody owns is saved, and the lead belongs to the caller", async () => {
    for (const outcome of ["no_answer", "wants_offer", "callback_requested"]) {
      const { id } = await make({ status: "contacting", assignedToId: null });
      expect(await leads.logLeadCall(id, { outcome, note: "Hívás", ...(outcome === "callback_requested" ? { callbackAt: LEAVE.toISOString() } : {}) }), outcome).toMatchObject({ success: true });
      expect(await get(id), outcome).toMatchObject({ assignedToId: userId });
    }
    const { id } = await make({ status: "qualified", assignedToId: null }); // stays in its stage: the call is only logged
    expect(await leads.logLeadCall(id, { outcome: "no_answer", note: "Hívás" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "qualified", assignedToId: userId });
  });

  it("a new lead with many company calls behind it can still be called", async () => {
    const { id } = await make({ status: "new", attempts: 8 });
    expect(await leads.logLeadCall(id, { outcome: "no_answer", note: "Nem vette fel" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "contacting", attempts: 6 });
    expect((await openTasks(id)).map((t) => t.type)).toEqual(["call"]); // one more call, not the closing mail
    for (const status of ["contacting", "recall"]) {
      expect(await leads.logLeadCall(id, { outcome: "no_answer", note: "Nem vette fel" })).toMatchObject({ success: true });
      expect(await get(id)).toMatchObject({ status });
    }
  });

  it("'Nyert' from a stage that waits for no answer leaves the offer alone and says so", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    expect(await leads.moveLead(id, "recall", { event: "offer_expired" })).toMatchObject({ success: true });
    expect(await leads.setLeadOutcomeAction(id, "won")).toMatchObject({ success: true, warning: expect.stringContaining("is not accepted") });
    expect(await get(id)).toMatchObject({ status: "won" });
    expect(await state(q.id)).toBe("sent");
    expect(await docs(id, "order")).toBe(0);
  });

  it("'Nyert' accepts only the offer the question named", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const v1 = await sent(id);
    const v2 = await sent(id);
    expect(await leads.getWinOffer(id)).toMatchObject({ stage: "offer_sent", out: { id: v2.id } });
    expect(await leads.setLeadOutcomeAction(id, "won", null, v1.id)).toHaveProperty("error");
    expect(await get(id)).toMatchObject({ status: "offer_sent", convertedDealId: null });
    expect(await leads.setLeadOutcomeAction(id, "won", null, v2.id)).toMatchObject({ success: true });
    expect([await state(v1.id), await state(v2.id)]).toEqual(["sent", "accepted"]);
  });

  it("the deal follows the offer that was accepted, not the older type on the lead", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    await sent(id, { template: "purchase", netHuf: 9_000_000 });
    await db.lead.update({ where: { id }, data: { offerType: "service" } });
    expect(await leads.setLeadOutcomeAction(id, "won")).toMatchObject({ success: true });
    const won = await get(id);
    expect(await db.deal.findUniqueOrThrow({ where: { id: won.convertedDealId! } })).toMatchObject({ customFields: { fromLeadId: id, saleKind: "machine", offerType: "purchase" } });
  });

  it("a lead without a company names it with the offer, and the sale goes on", async () => {
    for (const known of [false, true]) {
      const { id } = await make({ status: "contacting" });
      const name = `${MARK} Új ${known ? "Ismert" : "Cég"}`;
      const old = known ? await db.company.create({ data: { tenantId: 1, name: `${MARK} ÚJ ISMERT` } }) : null;
      await db.lead.update({ where: { id }, data: { companyId: null, contactId: null } });
      expect(await offers.createLeadOfferAction(id, { template: "demo" })).toHaveProperty("error");
      const both = await Promise.all([1, 2].map(() => offers.createLeadOfferAction(id, { template: "demo", companyName: name, ...(old ? { companyId: old.id } : {}) })));
      expect(both.some((r) => "success" in r)).toBe(true);
      expect(await db.company.count({ where: { name: { equals: name, mode: "insensitive" } } })).toBe(1);
      expect((await get(id)).companyId).not.toBeNull();
      const q = await quote(id);
      expect(await offers.markLeadOfferSentAction(q.id)).toEqual({ success: true });
      expect(await offers.acceptLeadOfferAction(q.id)).toEqual({ success: true });
      expect(await get(id)).toMatchObject({ status: "ordered" });
    }
  });

  const noCompany = async () => {
    const { id } = await make({ status: "contacting" });
    await db.lead.update({ where: { id }, data: { companyId: null, contactId: null } });
    return id;
  };
  it("a company that already has the typed name is shown, not taken: the user picks it or makes a new one", async () => {
    const name = `${MARK} Névrokon`;
    const old = await db.company.create({ data: { tenantId: 1, name, city: "Győr" } });
    const one = await noCompany(), two = await noCompany();
    expect(await offers.createLeadOfferAction(one, { template: "demo", companyName: ` ${MARK}   névrokon ` })).toEqual({ matches: [{ id: old.id, name, city: "Győr" }] });
    expect(await quote(one)).toBeNull();
    expect((await get(one)).companyId).toBeNull();
    expect(await offers.createLeadOfferAction(one, { template: "demo", companyName: name, companyId: old.id })).toMatchObject({ success: true });
    expect((await get(one)).companyId).toBe(old.id);
    expect(await offers.createLeadOfferAction(two, { template: "demo", companyName: `${MARK}  Névrokon`, newCompany: true })).toMatchObject({ success: true });
    const made = (await get(two)).companyId!;
    expect(made).not.toBe(old.id);
    expect(await db.company.findUniqueOrThrow({ where: { id: made } })).toMatchObject({ name });
  });
  it("% and _ in a company name are letters, not wildcards", async () => {
    await db.company.create({ data: { tenantId: 1, name: `${MARK} Fal Kft.` } });
    for (const typed of [`${MARK} %`, `${MARK} F_l Kft.`]) {
      const id = await noCompany();
      expect(await offers.createLeadOfferAction(id, { template: "demo", companyName: typed }), typed).toMatchObject({ success: true });
      expect(await db.company.findUniqueOrThrow({ where: { id: (await get(id)).companyId! } })).toMatchObject({ name: typed });
    }
  });
  it("a company that is not ours or is deleted cannot be picked", async () => {
    const gone = await db.company.create({ data: { tenantId: 1, name: `${MARK} Törölt`, deletedAt: new Date() } });
    const id = await noCompany();
    for (const companyId of [gone.id, 2_000_000_000]) {
      expect(await offers.createLeadOfferAction(id, { template: "demo", companyName: `${MARK} Törölt`, companyId })).toEqual({ error: expect.stringContaining("company") });
    }
    expect(await get(id)).toMatchObject({ companyId: null });
    expect(await quote(id)).toBeNull();
  });

  it("an older offer marked accepted after the order does not take over the job", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const v1 = await sent(id, { template: "big_service", netHuf: 900_000 });
    const v2 = await sent(id, { template: "big_service", netHuf: 480_000 });
    expect(await offers.acceptLeadOfferAction(v2.id)).toEqual({ success: true });
    await db.quote.update({ where: { id: v1.id }, data: { status: "accepted", acceptedAt: new Date(Date.now() + 60_000) } }); // what the Ajánlatok page does
    expect(await leads.getWinOffer(id)).toMatchObject({ out: { id: v2.id } });
    expect(await leads.setLeadOutcomeAction(id, "won", null, v2.id)).toMatchObject({ success: true });
    expect(await db.leadDocument.findMany({ where: { leadId: id, kind: "order" }, select: { quoteId: true } })).toEqual([{ quoteId: v2.id }]);
  });

  it("'Nyert' is refused when the offer it named was rejected meanwhile", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    await db.quote.update({ where: { id: q.id }, data: { status: "rejected" } });
    expect(await leads.setLeadOutcomeAction(id, "won", null, q.id)).toEqual({ error: expect.stringContaining("changed in the meantime") });
    expect(await get(id)).toMatchObject({ status: "offer_sent", convertedDealId: null });
  });

  it("'Nyert' is refused when the question showed no offer and one went out since", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    expect(await leads.setLeadOutcomeAction(id, "won", null, null)).toEqual({ error: expect.stringContaining("changed in the meantime") });
    expect(await get(id)).toMatchObject({ status: "offer_sent", convertedDealId: null });
    expect(await state(q.id)).toBe("sent");
    const bare = await make({ status: "contacting" });
    expect(await leads.setLeadOutcomeAction(bare.id, "won", null, null)).toMatchObject({ success: true });
  });

  it.each(["contacting", "qualified"])("an owner set while the call from %s is being saved is kept", async (status) => {
    const other = (await db.user.create({ data: { tenantId: 1, name: MARK, email: "it-lanc-2@example.test", passwordHash: "x" } })).id;
    const { id } = await make({ status, assignedToId: null });
    let call!: ReturnType<typeof leads.logLeadCall>;
    await db.$transaction(async (tx) => {
      await tx.lead.update({ where: { id }, data: { assignedToId: other } });
      call = leads.logLeadCall(id, { outcome: "no_answer", note: "Nem vette fel" }); // reads the lead without an owner, then waits for this row
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(await call).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ assignedToId: other });
    if (status === "contacting") expect((await openTasks(id)).map((t) => t.assignedToId)).toContain(other);
  });

  it("an offer marked accepted by hand does not outrank the newer one until the lead is ordered", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const v1 = await sent(id);
    await db.quote.update({ where: { id: v1.id }, data: { status: "accepted", acceptedAt: new Date() } }); // what the Ajánlatok page does
    const v2 = await draft(id);
    expect((await buttons(id))[0]).toBe("I sent it");
    expect(await offers.markLeadOfferSentAction(v2.id)).toEqual({ success: true });
    expect(await offers.acceptLeadOfferAction(v2.id)).toEqual({ success: true });
    expect(await db.leadDocument.count({ where: { leadId: id, kind: "order", quoteId: v2.id } })).toBe(1);
    expect(await docs(id, "order")).toBe(1);
  });

  it("after a refused offer and a reopen the lead starts with a call, and the old offer cannot be accepted", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    expect(await leads.logLeadCall(id, { outcome: "not_interested", note: "Drága", lostCode: "price", lostReason: "Drága" })).toMatchObject({ success: true });
    expect(await leads.setLeadOutcomeAction(id, "open", "They called back")).toMatchObject({ success: true });
    expect((await buttons(id))[0]).toBe("Call");
    expect(await leads.setLeadOutcomeAction(id, "won")).toMatchObject({ success: true });
    expect(await state(q.id)).toBe("sent");
  });

  it("'Új időpont' after a missed visit closes the old one", async () => {
    const { id } = await make({ status: "ordered", offerType: "service" });
    await db.lead.update({ where: { id }, data: { statusEnteredAt: new Date(Date.now() - 5 * DAY) } });
    const past = await visit(id, "job");
    await db.task.update({ where: { id: past.id }, data: { startsAt: new Date(Date.now() - DAY) } });
    expect((await buttons(id))[0]).toBe("Job done, get signature");
    const page = (await leadPage({ params: Promise.resolve({ id: String(id) }) })) as { props: { children: { props: { deal: object } } } };
    expect(page.props.children.props.deal).toMatchObject({ visits: [{ id: past.id, at: expect.any(Number) }] });
    const r = await (await booker())(id, "job", { replaceTaskId: past.id });
    expect(r).toMatchObject({ success: true });
    expect(await db.task.findUniqueOrThrow({ where: { id: past.id } })).toMatchObject({ status: "cancelled" });
    expect((await openTasks(id)).filter((t) => t.type === "meeting").map((t) => t.id)).toEqual([(r as { taskId: number }).taskId]);
  });

  /** Books LEAVE for a lead, the way the drawer does. */
  const booker = async () => {
    const town = await db.huSettlement.findFirstOrThrow({ where: { name: "Győr" } });
    await db.equipment.create({ data: { tenantId: 1, name: MARK, bookable: true, baseSettlementId: town.id } });
    return (leadId: number, kind: string, more: object = {}) => createBooking({ tenantId: 1, userId } as Parameters<typeof createBooking>[0], {
      leadId, settlementId: town.id, siteSource: "stated", kind, startsAt: LEAVE.toISOString(), overrideReason: "teszt időpont", ...more,
    });
  };
  const meetings = (leadId: number) => db.task.findMany({ where: { leadId, type: "meeting" }, orderBy: { id: "asc" } });

  it("an offer that is out, 'Demó foglalása', 'Demó megvolt', and the order", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    expect(await buttons(id)).toContain("Book a demo");
    const book = await booker();
    expect(await book(id, "single_machine_demo", { event: "demo_booked" })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "demo_booked", nextAction: "Demó", nextDue: LEAVE });
    expect((await buttons(id))[0]).toBe("Demo held");
    const [demo] = await meetings(id);
    await startAt(demo.id, -1);
    expect(await leads.moveLead(id, "demo_done", { event: "demo_delivered", visitTaskId: demo.id })).toMatchObject({ success: true });
    expect(await meetings(id)).toMatchObject([{ status: "done", completedAt: expect.any(Date) }]);
    expect(await buttons(id)).toContain("Accepted");
    expect(await offers.acceptLeadOfferAction(q.id)).toEqual({ success: true });
    expect(await get(id)).toMatchObject({ status: "ordered" });
    expect(await docs(id, "order")).toBe(1);
  });

  it("a booking and its stage move are one: two at once leave one demo, a refused move leaves none", async () => {
    const book = await booker();
    const { id } = await make({ status: "qualified", offerType: "service" });
    await sent(id);
    // A time the machine cannot make: refused with the alternatives, and the lead has not moved.
    const night = new Date(`${LEAVE.toISOString().slice(0, 10)}T02:00:00Z`).toISOString();
    expect(await book(id, "single_machine_demo", { event: "demo_booked", startsAt: night, overrideReason: undefined })).toMatchObject({ status: 409, check: { feasible: false } });
    expect(await get(id)).toMatchObject({ status: "offer_sent" });
    const both = await Promise.all([1, 2].map(() => book(id, "single_machine_demo", { event: "demo_booked" })));
    expect(both.filter((r) => "success" in r)).toHaveLength(1);
    expect(both.find((r) => "error" in r)).toMatchObject({ status: 409 });
    expect(await meetings(id)).toHaveLength(1);
    const other = await make({ status: "contacting" });
    expect(await book(other.id, "single_machine_demo", { event: "demo_booked" })).toMatchObject({ status: 409 });
    expect(await book(other.id, "job", { event: "order_won" })).toMatchObject({ status: 400 });
    expect(await meetings(other.id)).toHaveLength(0);
  });

  it.each(["new", "contacting"])("the first visit booked from %s moves the lead, also one nobody owns", async (status) => {
    const { id } = await make({ status, assignedToId: null });
    const r = await (await booker())(id, "job", { event: "call_meeting_booked" });
    expect(await get(id)).toMatchObject({ status: "discovery_booked", nextAction: "Egyeztetés", nextDue: LEAVE, assignedToId: userId });
    // In call mode the call is logged against it afterwards.
    expect(await leads.logLeadCall(id, { outcome: "meeting_booked", note: "Időpont", existingBookingTaskId: (r as { taskId: number }).taskId })).toMatchObject({ success: true });
    expect(await get(id)).toMatchObject({ status: "discovery_booked", nextDue: LEAVE });
    expect(await meetings(id)).toHaveLength(1);
  });

  const startAt = (id: number, days: number) => db.task.update({ where: { id }, data: { startsAt: new Date(Date.now() + days * DAY) } });
  const done = (id: number) => db.task.update({ where: { id }, data: { status: "done" } });
  const statuses = async (leadId: number) => (await meetings(leadId)).map((t) => t.status);

  it.each([false, true])("yesterday's demo is ticked done, the next is in 8 days: 'Demó megvolt' leaves that one alone (id sent: %s)", async (named) => {
    const { id } = await make({ status: "demo_booked" });
    const a = await visit(id, "single_machine_demo"), b = await visit(id, "single_machine_demo");
    await startAt(a.id, -1); await done(a.id); await startAt(b.id, 8);
    expect(await leads.moveLead(id, "demo_done", { event: "demo_delivered", ...(named ? { visitTaskId: b.id } : {}) })).toMatchObject({ success: true });
    expect(await statuses(id)).toEqual(["done", "created"]);
  });

  it.each([false, true])("day 1 of a job is ticked done, day 2 is next week: the sign-off leaves day 2 alone (id sent: %s)", async (named) => {
    const { id } = await make({ status: "ordered", offerType: "service" });
    await db.lead.update({ where: { id }, data: { statusEnteredAt: new Date(Date.now() - 5 * DAY) } });
    const a = await visit(id, "job"), b = await visit(id, "job");
    await startAt(a.id, -1); await done(a.id); await startAt(b.id, 7);
    expect(await documents.signOffLeadAction(id, { signerName: "Kiss Anna", signature, doneScope: "Kész", ...(named ? { visitTaskId: b.id } : {}) })).toMatchObject({ success: true });
    expect(await statuses(id)).toEqual(["done", "created"]);
  });

  it.each([false, true])("a visit missed 3 days ago stays open when today's is closed (id sent: %s)", async (named) => {
    const { id } = await make({ status: "demo_booked" });
    const missed = await visit(id, "single_machine_demo"), today = await visit(id, "single_machine_demo");
    await startAt(missed.id, -3); await startAt(today.id, 0);
    expect(await leads.moveLead(id, "demo_done", { event: "demo_delivered", ...(named ? { visitTaskId: today.id } : {}) })).toMatchObject({ success: true });
    expect(await statuses(id)).toEqual(["created", "done"]);
  });

  it("the visit of another lead is never closed", async () => {
    const mine = await make({ status: "demo_booked" }), other = await make({ status: "demo_booked" });
    const theirs = await visit(other.id, "single_machine_demo");
    await startAt(theirs.id, -1);
    expect(await leads.moveLead(mine.id, "demo_done", { event: "demo_delivered", visitTaskId: theirs.id })).toMatchObject({ success: true });
    expect(await statuses(other.id)).toEqual(["created"]);
  });

  it("two bookings at once from 'Minősítve' leave one demo", async () => {
    const { id } = await make({ status: "qualified" });
    const book = await booker();
    const both = await Promise.all([1, 2].map(() => book(id, "single_machine_demo")));
    expect(both.filter((r) => "success" in r)).toHaveLength(1);
    expect(both.find((r) => "error" in r)).toMatchObject({ status: 409, error: expect.stringContaining("már van időpont") });
    expect(await statuses(id)).toEqual(["created"]);
  });

  it("a second day of a job is kept beside the first, only when it is asked for, and once", async () => {
    const { id } = await make({ status: "ordered", offerType: "service" });
    const first = await visit(id, "job"); // in 9 days; the new one is in 30
    const book = await booker();
    expect(await book(id, "job")).toMatchObject({ status: 409 });
    const both = await Promise.all([1, 2].map(() => book(id, "job", { keepTaskIds: [first.id] })));
    expect(both.filter((r) => "success" in r)).toHaveLength(1);
    expect(await statuses(id)).toEqual(["created", "created"]);
    expect(await get(id)).toMatchObject({ nextAction: "Helyszíni munka", nextDue: first.startsAt }); // the nearer day is the next step
  });

  it("the sign-off closes the visit of this job as done, and nothing else", async () => {
    const { id } = await make({ status: "ordered", offerType: "service" });
    await db.lead.update({ where: { id }, data: { statusEnteredAt: new Date(Date.now() - 5 * DAY) } });
    const before = await visit(id, "job"), past = await visit(id, "job"), demo = await visit(id, "single_machine_demo");
    await db.task.update({ where: { id: before.id }, data: { startsAt: new Date(Date.now() - 9 * DAY) } });
    await db.task.update({ where: { id: past.id }, data: { startsAt: new Date(Date.now() - DAY) } });
    expect(await sign(id)).toMatchObject({ success: true });
    expect((await meetings(id)).map((t) => [t.id, t.status])).toEqual([[before.id, "created"], [past.id, "done"], [demo.id, "created"]]);
  });

  it("'Elfogadta' is refused when the page showed no offer and one went out since", async () => {
    const { id } = await make({ status: "qualified", offerType: "service" });
    const q = await sent(id);
    expect(await leads.moveLead(id, "ordered", { event: "offer_accepted", acceptQuoteId: null })).toEqual({ error: expect.stringContaining("changed in the meantime") });
    expect(await leads.logLeadCall(id, { outcome: "offer_accepted", note: "Mehet", acceptQuoteId: null })).toEqual({ error: expect.stringContaining("changed in the meantime") });
    expect(await get(id)).toMatchObject({ status: "offer_sent" });
    expect(await state(q.id)).toBe("sent");
    const bare = await make({ status: "offer_sent" }); // its offer was made outside the CRM
    expect(await leads.logLeadCall(bare.id, { outcome: "offer_accepted", note: "Mehet", acceptQuoteId: null })).toMatchObject({ success: true });
    expect(await get(bare.id)).toMatchObject({ status: "ordered" });
  });
});
