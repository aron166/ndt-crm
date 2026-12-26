// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A job from the yes to the money, through the real actions, and what of it the sale may not know. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Munka";
const DAY = 86_400_000;
const SIGNATURE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => {
    const { userId } = await getActor();
    return userId == null ? { error: "NOT_A_CRM_USER" } : { tenantId, userId, actor: "user" as const };
  },
  getActor, requireCrmUser: async () => null, requirePermission: async () => null,
}));
// No mail, and nothing else, may leave from here.
const network = vi.fn(() => { throw new Error("network call in a test"); });
vi.stubGlobal("fetch", network);

describe.skipIf(!enabled)("a job (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let leads: typeof import("@/app/actions/leads");
  let offers: typeof import("@/app/actions/offers");
  let work: typeof import("@/app/actions/work");
  let read: typeof import("@/lib/work/read");
  let createBooking: (typeof import("@/lib/booking/route-service"))["createBooking"];
  let userId: number, companyId: number, contactId: number, personId: number, settings: unknown;

  async function clean() {
    const lead = { subject: { startsWith: MARK } };
    await db.leadDocument.deleteMany({ where: { lead } });
    await db.task.deleteMany({ where: { lead } });
    await db.workEvent.deleteMany({ where: { work: { lead } } });
    await db.work.deleteMany({ where: { lead } });
    await db.quote.deleteMany({ where: { lead } });
    await db.interaction.deleteMany({ where: { lead } });
    await db.leadStatusHistory.deleteMany({ where: { lead } });
    await db.lead.deleteMany({ where: lead });
    await db.deal.deleteMany({ where: { title: MARK } });
    await db.equipment.deleteMany({ where: { name: MARK } });
    await db.contact.deleteMany({ where: { company: { name: { startsWith: MARK } } } });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.user.deleteMany({ where: { email: "it-munka@example.test" } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    leads = await import("@/app/actions/leads");
    offers = await import("@/app/actions/offers");
    work = await import("@/app/actions/work");
    read = await import("@/lib/work/read");
    ({ createBooking } = await import("@/lib/booking/route-service"));
    settings = (await db.tenant.findUniqueOrThrow({ where: { id: 1 }, select: { settings: true } })).settings;
    const issuer = { legalName: "Minta Kft.", brand: "Minta", address: "Győr", taxNumber: "1", companyRegNo: "1" };
    await db.tenant.update({ where: { id: 1 }, data: { settings: { ...((settings ?? {}) as object), offers: { issuer } } } });
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: "it-munka@example.test", passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.` } })).id;
    personId = (await db.person.create({ data: { tenantId: 1, firstName: "Anna", lastName: MARK, phone: "+36300000001" } })).id;
    contactId = (await db.contact.create({ data: { tenantId: 1, companyId, personId, phone: "+36300000001" } })).id;
  });
  afterEach(() => expect(network).not.toHaveBeenCalled());
  afterAll(async () => {
    vi.unstubAllGlobals();
    await clean();
    await db.tenant.update({ where: { id: 1 }, data: { settings: settings as object } });
    await db.$disconnect();
  });

  const SALE = { status: "qualified", offerType: "service", nextAction: "Ajánlat", nextDue: new Date() };
  const lead = (data: object = {}) => db.lead.create({ data: { tenantId: 1, companyId, contactId, assignedToId: userId, subject: MARK, statusEnteredAt: new Date(), ...SALE, ...data } });
  /** Somebody at home: no company, not even one we made up. */
  const privateLead = async () => {
    const l = await lead({ companyId: null, contactId: null, buyerType: "private" });
    await db.opportunityPerson.create({ data: { tenantId: 1, leadId: l.id, personId, roles: ["asked"], isMain: true } });
    return l;
  };
  const get = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
  const job = (id: number) => db.work.findUniqueOrThrow({ where: { id } });
  const events = async (workId: number) => (await db.workEvent.findMany({ where: { workId }, orderBy: { id: "asc" } })).map((e) => e.event);
  const step = (id: number, s: Parameters<typeof work.workStepAction>[1]) => work.workStepAction(id, s);
  const sent = async (leadId: number, input: Parameters<typeof offers.createLeadOfferAction>[1]) => {
    expect(await offers.createLeadOfferAction(leadId, input)).toMatchObject({ success: true });
    const q = (await db.quote.findFirst({ where: { leadId }, orderBy: { id: "desc" } }))!;
    expect(await offers.markLeadOfferSentAction(q.id)).toMatchObject({ success: true });
    return q;
  };
  const accept = async (quoteId: number) => {
    const r = await offers.acceptOfferAction(quoteId, { via: "in_person", note: "Kezet ráztunk" });
    expect(r).toMatchObject({ success: true });
    return (r as { workId: number }).workId;
  };
  const ordered = async (input: Parameters<typeof offers.createLeadOfferAction>[1] = { template: "big_service", netHuf: 480_000 }, l?: { id: number }) => {
    const { id } = l ?? (await lead());
    return { leadId: id, workId: await accept((await sent(id, input)).id) };
  };
  const sign = (id: number, more: object = {}) => work.signOffWorkAction(id, { signerName: "Kiss Anna", signature: SIGNATURE, doneScope: "Hat hely kész", ...more });
  const visit = (leadId: number, workId: number | null, days: number, kind = "job") => db.task.create({
    data: { tenantId: 1, companyId, leadId, workId, title: "Alkalom", type: "meeting", status: "created", bookingKind: kind, startsAt: new Date(Date.now() + days * DAY), dueDate: new Date(Date.now() + days * DAY) },
  });
  const visits = async (leadId: number) => (await db.task.findMany({ where: { leadId, type: "meeting" }, orderBy: { id: "asc" } })).map((t) => t.status);
  /** Everything a sale holds: a step of the job may change none of it. */
  const sale = async (id: number) => JSON.stringify([await get(id), await db.leadStatusHistory.count({ where: { leadId: id } }), await db.task.count({ where: { leadId: id, workId: null } })]);

  it("from the yes to the money, and the sale does not move with it", async () => {
    const { leadId, workId } = await ordered();
    expect(await get(leadId)).toMatchObject({ status: "won", outcome: "won", nextAction: null, nextDue: null });
    const before = await sale(leadId);
    expect(await job(workId)).toMatchObject({ kind: "service", companyId, personId, title: MARK, acceptedVia: "in_person", nextDue: expect.any(Date) });
    await visit(leadId, workId, 0);
    expect(await sign(workId)).toMatchObject({ success: true });
    expect(await visits(leadId)).toEqual(["done"]);
    expect(await db.leadDocument.findFirst({ where: { workId, kind: "completion" } })).toMatchObject({ leadId });
    expect(await step(workId, { do: "paid" })).toEqual({ error: expect.stringContaining("invoice") });
    expect(await step(workId, { do: "invoice", number: "T-1", due: "2027-02-01" })).toEqual({ success: true });
    expect(await job(workId)).toMatchObject({ invoiceNumber: "T-1", paymentDue: new Date("2027-02-01"), nextDue: new Date("2027-02-01") });
    expect(await step(workId, { do: "paid" })).toEqual({ success: true });
    expect(await job(workId)).toMatchObject({ paidAt: expect.any(Date), nextDue: null });
    expect(await events(workId)).toEqual(["accepted", "signed", "invoiced", "paid"]);
    expect(await sale(leadId)).toBe(before);
  });

  it("a private person without a company gets an offer, a job, both papers and a paid invoice", async () => {
    const { leadId, workId } = await ordered({ template: "big_service", netHuf: 65_000 }, await privateLead());
    expect(await job(workId)).toMatchObject({ companyId: null, personId });
    expect(await db.quote.findFirstOrThrow({ where: { leadId } })).toMatchObject({ companyId: null, personId, status: "accepted" });
    expect(await sign(workId)).toMatchObject({ success: true });
    const papers = await db.leadDocument.findMany({ where: { workId }, orderBy: { id: "asc" } });
    expect(papers.map((p) => p.kind)).toEqual(["order", "completion"]);
    for (const p of papers) expect(p.data).toMatchObject({ customer: { company: null, contactName: `${MARK} Anna` } });
    await step(workId, { do: "invoice", number: "T-2" });
    await step(workId, { do: "paid" });
    expect((await read.works(1, { personId })).map((w) => [w.id, w.customer.includes("Anna"), w.finished])).toEqual([[workId, true, true]]);
  });

  it("a free demo is a job of its own: the sale stays open, goes on after it, and the main yes makes a second job", async () => {
    const l = await privateLead();
    const { workId: demo } = await ordered({ template: "demo", netHuf: 0 }, l);
    expect(await job(demo)).toMatchObject({ kind: "demo", netAmount: expect.anything() });
    expect(Number((await job(demo)).netAmount)).toBe(0);
    expect(await get(l.id)).toMatchObject({ status: "demo_booked", outcome: "open", nextDue: expect.any(Date) });
    expect(await step(demo, { do: "invoice", number: "X" })).toEqual({ error: expect.stringContaining("free") });
    expect(await step(demo, { do: "done" })).toEqual({ success: true });
    expect(await job(demo)).toMatchObject({ doneAt: expect.any(Date), nextDue: null });
    expect(await get(l.id)).toMatchObject({ status: "demo_done", outcome: "open", nextDue: expect.any(Date) });
    expect(await step(demo, { do: "undo" })).toHaveProperty("error"); // its sale went on already
    const main = await accept((await sent(l.id, { template: "big_service", netHuf: 65_000 })).id);
    expect(main).not.toBe(demo);
    expect(await get(l.id)).toMatchObject({ status: "won" });
  });

  it("a demo that is called off sends its sale back to where it was", async () => {
    const plain = await lead();
    const { workId: a } = await ordered({ template: "demo", netHuf: 0 }, plain);
    expect(await step(a, { do: "cancel", reason: "Betegség" })).toEqual({ success: true });
    expect(await get(plain.id)).toMatchObject({ status: "qualified", outcome: "open", nextDue: expect.any(Date) });
    const priced = await lead();
    const price = await sent(priced.id, { template: "big_service", netHuf: 480_000 });
    const { workId: b } = await ordered({ template: "demo", netHuf: 0 }, priced);
    expect(await step(b, { do: "cancel", reason: "Betegség" })).toEqual({ success: true });
    expect(await get(priced.id)).toMatchObject({ status: "offer_sent" });
    expect(await accept(price.id)).toEqual(expect.any(Number));
  });

  it("a sale that is lost calls off the demo that was still to come, with its booked time; one that was held stays", async () => {
    const l = await lead();
    const { workId } = await ordered({ template: "demo", netHuf: 0 }, l);
    await visit(l.id, workId, 5, "single_machine_demo");
    expect(await leads.setLeadOutcomeAction(l.id, "lost", "price")).toMatchObject({ success: true });
    expect(await job(workId)).toMatchObject({ cancelledAt: expect.any(Date), nextDue: null });
    expect(await visits(l.id)).toEqual(["cancelled"]);
    const two = await lead();
    const { workId: held } = await ordered({ template: "demo", netHuf: 0 }, two);
    await step(held, { do: "done" });
    await leads.setLeadOutcomeAction(two.id, "lost", "price");
    expect(await job(held)).toMatchObject({ cancelledAt: null, doneAt: expect.any(Date) });
  });

  it("a rental waits for the equipment to come back", async () => {
    const { workId } = await ordered({ template: "rental", netHuf: 900_000, months: 3 });
    const back = new Date(Date.now() + 90 * DAY);
    expect(await step(workId, { do: "start", back: new Date(Date.now() - 2 * DAY) })).toHaveProperty("error");
    expect(await step(workId, { do: "start", back })).toEqual({ success: true });
    expect(await job(workId)).toMatchObject({ kind: "rental", startedAt: expect.any(Date), nextDue: back });
    await step(workId, { do: "invoice", number: "B-1" }); // paid before it is back
    await step(workId, { do: "paid" });
    expect((await job(workId)).nextDue).toEqual(back);
    await step(workId, { do: "done" });
    expect(await job(workId)).toMatchObject({ nextDue: null, doneAt: expect.any(Date) });
  });

  it("one wrong tap is taken back, step by step, and the history keeps both", async () => {
    const { workId } = await ordered();
    await step(workId, { do: "done" });
    await step(workId, { do: "invoice", number: "T-3" });
    await step(workId, { do: "undo" });
    expect(await job(workId)).toMatchObject({ invoicedAt: null, invoiceNumber: null, paymentDue: null, doneAt: expect.any(Date) });
    await step(workId, { do: "undo" });
    expect(await job(workId)).toMatchObject({ doneAt: null, nextDue: expect.any(Date) });
    expect(await step(workId, { do: "undo" })).toHaveProperty("error");
    expect(await events(workId)).toEqual(["accepted", "done", "invoiced", "undone", "undone"]);
  });

  it("the same step tapped twice at once is taken once", async () => {
    const { workId } = await ordered();
    await Promise.all([1, 2, 3].map(() => step(workId, { do: "done" })));
    await Promise.all([1, 2].map((n) => step(workId, { do: "invoice", number: `T-${n}` })));
    await Promise.all([1, 2].map(() => step(workId, { do: "paid" })));
    expect(await events(workId)).toEqual(["accepted", "done", "invoiced", "paid"]);
  });

  it("signed twice: one paper, one step; a price changed on site is the price of the job", async () => {
    const { workId } = await ordered();
    const scopeChange = { text: "Két hellyel több", newNetHuf: 560_000 };
    const both = await Promise.all([sign(workId, { scopeChange }), sign(workId, { scopeChange })]);
    expect(both).toMatchObject([{ success: true }, { success: true }]);
    expect(await db.leadDocument.count({ where: { workId, kind: "completion" } })).toBe(1);
    expect(Number((await job(workId)).netAmount)).toBe(560_000);
    expect(await events(workId)).toEqual(["accepted", "signed"]);
  });

  it("a cancelled job says why, frees its booked time, and the yes stays a yes", async () => {
    const { leadId, workId } = await ordered();
    await visit(leadId, workId, 5);
    expect(await step(workId, { do: "cancel", reason: " " })).toHaveProperty("error");
    expect(await step(workId, { do: "cancel", reason: "Elhalasztották az építkezést" })).toEqual({ success: true });
    expect(await visits(leadId)).toEqual(["cancelled"]);
    expect(await job(workId)).toMatchObject({ cancelReason: "Elhalasztották az építkezést", nextDue: null });
    expect(await get(leadId)).toMatchObject({ status: "won" });
    expect(await step(workId, { do: "done" })).toEqual({ error: "This job is over" });
    const other = await ordered();
    await step(other.workId, { do: "invoice", number: "T-4" });
    expect(await step(other.workId, { do: "cancel", reason: "Nem kell" })).toEqual({ error: expect.stringContaining("invoice is out") });
  });

  it("a time booked for a job is its next day; a new time takes the old one's place; a second day only when asked for", async () => {
    const { leadId, workId } = await ordered();
    const town = await db.huSettlement.findFirstOrThrow({ where: { name: "Győr" } });
    await db.equipment.create({ data: { tenantId: 1, name: MARK, bookable: true, baseSettlementId: town.id } });
    const before = await sale(leadId);
    const book = (days: number, more: object = {}) => createBooking({ tenantId: 1, userId } as Parameters<typeof createBooking>[0], {
      workId, settlementId: town.id, siteSource: "stated", kind: "job", startsAt: new Date(Date.now() + days * DAY).toISOString(), overrideReason: "teszt időpont", ...more,
    });
    const due = async () => (await read.works(1, { id: workId }))[0].due;
    const one = (await book(20)) as { taskId: number };
    expect(one).toMatchObject({ success: true });
    const first = await db.task.findUniqueOrThrow({ where: { id: one.taskId } });
    expect(first).toMatchObject({ workId, leadId });
    expect(await due()).toEqual(first.startsAt);
    expect(await book(30)).toMatchObject({ status: 409 });
    expect(await book(40, { keepTaskIds: [one.taskId] })).toMatchObject({ success: true });
    expect(await due()).toEqual(first.startsAt); // the nearer day
    const all = await db.task.findMany({ where: { workId, status: "created" }, orderBy: { id: "asc" } });
    expect(await book(25, { replaceTaskId: one.taskId, keepTaskIds: [all[1].id] })).toMatchObject({ success: true });
    expect(await visits(leadId)).toEqual(["cancelled", "created", "created"]);
    await step(workId, { do: "done" });
    expect(await book(50)).toHaveProperty("error");
    expect(await sale(leadId)).toBe(before); // a booking of the job never touches the sale
  });

  it("what is due today is on the list of its owner, and a job is never deleted with its sale", async () => {
    const { leadId, workId } = await ordered();
    const { loadDashboard } = await import("@/app/(app)/_today/load");
    const mine = async () => { const { needs } = await loadDashboard(1, userId, new Date(), false, "mine"); return [...needs.booked, ...needs.also].flatMap((r) => (r.key.startsWith("w") ? Number(r.key.slice(1)) : [])); };
    expect(await mine()).not.toContain(workId);
    await step(workId, { do: "date", due: new Date() });
    expect(await mine()).toContain(workId);
    const { getDailyDigest } = await import("@/lib/leads/lifecycle-sweep");
    const digest = await getDailyDigest(1);
    expect(digest.jobs.map((w) => w.id)).toContain(workId);
    expect(digest.text).toMatch(/Mai és lejárt munkák \(\d+\)/);
    expect(digest.text).toContain(`- ${MARK} Kft.: felmérés, ${MARK} (${MARK})`);
    await step(workId, { do: "date", due: new Date(Date.now() + 5 * DAY) });
    expect((await getDailyDigest(1)).jobs.map((w) => w.id)).not.toContain(workId);
    expect(await leads.deleteLead(leadId)).toEqual({ error: expect.stringContaining("job") });
    expect(await get(leadId)).toBeTruthy();
  });

  it("somebody at home who leaves only a phone: no company is made up, and the opportunity is theirs", async () => {
    const r = await leads.createLead({ name: `Kati ${MARK}`, phone: "+36301112233", source: "telefon" });
    expect(r).toMatchObject({ success: true });
    const id = (r as { leadId: number }).leadId;
    await db.lead.update({ where: { id }, data: { subject: MARK } }); // so that the clean-up finds it
    expect(await get(id)).toMatchObject({ companyId: null, contactId: null, buyerType: "private", assignedToId: userId });
    const main = await db.opportunityPerson.findFirstOrThrow({ where: { leadId: id, isMain: true }, select: { person: { select: { id: true, phone: true } } } });
    expect(main.person.phone).toBe("+36301112233");
    expect(await db.company.count({ where: { name: { contains: "érdeklődő) Kati" } } })).toBe(0);
    const { workId } = await ordered({ template: "demo", netHuf: 0 }, { id });
    expect(await job(workId)).toMatchObject({ companyId: null, personId: main.person.id });
    await db.person.update({ where: { id: main.person.id }, data: { lastName: MARK } });
  });

  it("another business neither reads it nor moves it", async () => {
    const { workId } = await ordered();
    const service = await import("@/lib/work/service");
    const ctx = { tenantId: 999_999, userId, actor: "user" as const };
    for (const r of [await service.completeWork(workId, ctx), await service.payWork(workId, ctx), await service.cancelWork(workId, "idegen", ctx), await service.noteWork(workId, "idegen", ctx)]) expect(r).toEqual({ error: "Job not found" });
    expect(await read.loadWork(999_999, workId)).toBeNull();
    expect(await read.works(999_999, { id: workId })).toEqual([]);
    expect(await events(workId)).toEqual(["accepted"]);
  });

  it("only a person says yes or takes a step", async () => {
    const { acceptOffer } = await import("@/lib/leads/service");
    const service = await import("@/lib/work/service");
    const l = await lead();
    const q = await sent(l.id, { template: "big_service", netHuf: 480_000 });
    const agent = { tenantId: 1, userId: null, actor: "agent" as const, actorAgentId: "it" };
    expect(await acceptOffer(q.id, { via: "email", note: "Elfogadom" }, agent)).toHaveProperty("error");
    expect(await db.work.count({ where: { leadId: l.id } })).toBe(0);
    for (const note of ["", "  "]) expect(await offers.acceptOfferAction(q.id, { via: "email", note })).toHaveProperty("error");
    const workId = await accept(q.id);
    expect(await service.completeWork(workId, agent)).toHaveProperty("error");
    getActor.mockResolvedValue({ userId: null, email: null });
    expect(await step(workId, { do: "done" })).toEqual({ error: "NOT_A_CRM_USER" });
    expect(await job(workId)).toMatchObject({ doneAt: null });
  });

  it("a time booked before the yes is the time of the job", async () => {
    const l = await lead();
    const q = await sent(l.id, { template: "demo", netHuf: 0 });
    const demoDay = await visit(l.id, null, 3, "single_machine_demo");
    const workId = await accept(q.id);
    expect(await db.task.findUniqueOrThrow({ where: { id: demoDay.id } })).toMatchObject({ workId, status: "created" });
    expect(await job(workId)).toMatchObject({ nextDue: demoDay.startsAt });
    expect(await get(l.id)).toMatchObject({ status: "demo_booked", nextDue: demoDay.startsAt });
    // The visit of another kind stays with the sale.
    const other = await lead();
    const q2 = await sent(other.id, { template: "big_service", netHuf: 480_000 });
    const demo2 = await visit(other.id, null, 3, "single_machine_demo"), site = await visit(other.id, null, 5);
    const second = await accept(q2.id);
    expect(await db.task.findUniqueOrThrow({ where: { id: demo2.id } })).toMatchObject({ workId: null });
    expect(await db.task.findUniqueOrThrow({ where: { id: site.id } })).toMatchObject({ workId: second });
    // A visit to somebody's home is a site visit, not a demo.
    const home = await lead(), tryIt = await lead();
    const homeOffer = await sent(home.id, { template: "big_service", netHuf: 480_000 }), demoOffer = await sent(tryIt.id, { template: "demo", netHuf: 0 });
    const survey = await visit(home.id, null, 7, "private"), notDemo = await visit(tryIt.id, null, 7, "private");
    const third = await accept(homeOffer.id);
    await accept(demoOffer.id);
    expect(await db.task.findUniqueOrThrow({ where: { id: survey.id } })).toMatchObject({ workId: third });
    expect(await db.task.findUniqueOrThrow({ where: { id: notDemo.id } })).toMatchObject({ workId: null });
  });

  it("the sale of an accepted demo cannot run ahead of the demo", async () => {
    const { leadId, workId } = await ordered({ template: "demo", netHuf: 0 });
    expect(await leads.moveLead(leadId, "recall")).toHaveProperty("error");
    for (const to of ["demo_done", "contacting"]) expect(await leads.moveLead(leadId, to, { recallReason: "timing", recallDate: new Date(Date.now() + 5 * DAY).toISOString() } as never)).toEqual({ error: expect.stringContaining("job") });
    expect(await get(leadId)).toMatchObject({ status: "demo_booked" });
    expect(await job(workId)).toMatchObject({ doneAt: null, cancelledAt: null });
  });

  it("a pause needs a date and a reason: the question after a ticked task offers no such stage, and no bare move makes one", async () => {
    const l = await lead({ status: "contacting" });
    const task = await db.task.create({ data: { tenantId: 1, leadId: l.id, title: "Demó", type: "meeting", status: "done" } });
    expect((await leads.getLeadStagePrompt(task.id))!.statuses.map((x) => x.key)).not.toContain("recall");
    expect(await leads.moveLead(l.id, "recall")).toEqual({ error: "Pause it with a date and a reason" });
    expect(await get(l.id)).toMatchObject({ status: "contacting" });
  });

  it("lost and an invoice at the same moment: one of them wins, nothing breaks", async () => {
    for (let i = 0; i < 4; i++) {
      const { leadId, workId } = await ordered({ template: "demo", netHuf: 50_000 });
      const [lost] = await Promise.all([leads.setLeadOutcomeAction(leadId, "lost", "timing"), step(workId, { do: "invoice", number: "T-9", due: "2027-02-01" })]);
      expect(lost).toMatchObject({ success: true });
      const w = await job(workId);
      expect(Boolean(w.cancelledAt)).toBe(!w.invoicedAt);
    }
  });

  it("a signature and a lost sale at the same moment do not block each other", async () => {
    for (let i = 0; i < 6; i++) {
      const { leadId, workId } = await ordered({ template: "demo", netHuf: 0 });
      const [signed, lost] = await Promise.all([sign(workId), leads.setLeadOutcomeAction(leadId, "lost", "timing")]);
      expect(lost).toMatchObject({ success: true });
      const w = await job(workId);
      expect(Boolean(w.doneAt)).toBe("success" in signed); // signed first, or called off first
      expect(Boolean(w.cancelledAt)).toBe(!w.doneAt);
    }
  });

  it("the question whether they said yes is answered by the yes", async () => {
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const l = await lead();
    const q = await sent(l.id, { template: "demo", netHuf: 0 });
    await db.lead.update({ where: { id: l.id }, data: { status: "demo_booked", nextAction: "Demó", nextDue: new Date(Date.now() + DAY) } });
    expect(await logLeadCallOutcome(l.id, { outcome: "offer_accepted", note: "Jöhet a demó" }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "it" })).not.toHaveProperty("error");
    const asks = { leadId: l.id, title: { startsWith: "Elfogadta" }, status: "created" };
    expect(await db.task.count({ where: asks })).toBe(1);
    await accept(q.id);
    expect(await db.task.count({ where: asks })).toBe(0);
  });

  it("a step taken back brings back the day and the price from before it", async () => {
    const rental = (await ordered({ template: "rental", netHuf: 300_000, months: 3 } as never)).workId;
    const planned = (await job(rental)).nextDue;
    expect(await step(rental, { do: "start", back: "2027-03-01" })).toEqual({ success: true });
    expect(await step(rental, { do: "done" })).toEqual({ success: true });
    expect(await step(rental, { do: "undo" })).toEqual({ success: true });
    expect(await job(rental)).toMatchObject({ doneAt: null, nextDue: new Date("2027-03-01") });
    expect(await step(rental, { do: "undo" })).toEqual({ success: true });
    expect(await job(rental)).toMatchObject({ startedAt: null, nextDue: planned });
    // An invoice sent early and taken back does not undo a day chosen after it.
    expect(await step(rental, { do: "start", back: "2027-03-01" })).toEqual({ success: true });
    expect(await step(rental, { do: "invoice", number: "T-2", due: "2027-02-01" })).toEqual({ success: true });
    expect(await step(rental, { do: "date", due: "2027-04-01" })).toEqual({ success: true });
    expect(await step(rental, { do: "undo" })).toEqual({ success: true });
    expect(await job(rental)).toMatchObject({ invoicedAt: null, nextDue: new Date("2027-04-01") });
    const { workId } = await ordered();
    expect(await sign(workId, { scopeChange: { text: "Elírás", newNetHuf: 0 } })).toMatchObject({ success: true });
    expect(await step(workId, { do: "undo" })).toEqual({ success: true });
    expect(Number((await job(workId)).netAmount)).toBe(480_000);
  });

  it("a new owner takes over the job as it is, with its booked time", async () => {
    const { leadId, workId } = await ordered();
    await sign(workId);
    await step(workId, { do: "invoice", number: "T-1", due: "2027-02-01" });
    const late = new Date(Date.now() - 10 * DAY);
    await db.work.update({ where: { id: workId }, data: { nextDue: late, paymentDue: late, assignedToId: null } });
    expect(await step(workId, { do: "owner", userId })).toEqual({ success: true });
    expect(await job(workId)).toMatchObject({ nextDue: late, assignedToId: userId });
    const next = await ordered(undefined, await lead());
    const t = await visit(next.leadId, next.workId, 4);
    expect(await step(next.workId, { do: "owner", userId })).toEqual({ success: true });
    expect(await db.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ assignedToId: userId });
  });

  it("the signed sheet names one person, not two", async () => {
    const { leadId, workId } = await ordered();
    const bela = await db.person.create({ data: { tenantId: 1, firstName: "Béla", lastName: MARK, phone: "+36300000002", email: "bela@example.test" } });
    const c = await db.contact.create({ data: { tenantId: 1, companyId, personId: bela.id, phone: "+36300000002", email: "bela@example.test" } });
    await db.lead.update({ where: { id: leadId }, data: { contactId: c.id } });
    await db.person.update({ where: { id: personId }, data: { phone: null } }); // her number is only on her contact at the company
    await sign(workId);
    const { data } = await db.leadDocument.findFirstOrThrow({ where: { workId, kind: "completion" } });
    expect((data as { customer: object }).customer).toMatchObject({ contactName: `${MARK} Anna`, phone: "+36300000001", email: null });
  });

  it("a corrected phone number reaches the sale of a private person", async () => {
    const { updatePerson } = await import("@/app/actions/persons");
    const l = await privateLead();
    await db.lead.update({ where: { id: l.id }, data: { customFields: { contact_phone: "+36309999999" } } });
    expect(await updatePerson(personId, { firstName: "Anna", lastName: MARK, phone: "+36301112222" } as never)).not.toHaveProperty("error");
    expect((await get(l.id)).customFields).toMatchObject({ corrected_phone: "+36301112222" });
    // The old code made a deal of every won sale: its open job is dialled all the same.
    const { leadId } = await ordered();
    const deal = await db.deal.create({ data: { tenantId: 1, companyId, title: MARK } });
    await db.lead.update({ where: { id: leadId }, data: { convertedDealId: deal.id, customFields: { contact_phone: "+36309999999" } } });
    expect(await updatePerson(personId, { firstName: "Anna", lastName: MARK, phone: "+36303334444" } as never)).not.toHaveProperty("error");
    expect((await get(leadId)).customFields).toMatchObject({ corrected_phone: "+36303334444" });
  });

  it("a corrected company goes to the job that is still open", async () => {
    const { leadId, workId } = await ordered();
    const right = await db.company.create({ data: { tenantId: 1, name: `${MARK} Jó Kft.` } });
    const form = new FormData();
    form.set("companyId", String(right.id));
    expect(await leads.updateLead(leadId, form)).toEqual({ success: true });
    expect(await job(workId)).toMatchObject({ companyId: right.id });
  });

  it("a corrected company and a changed stage at the same moment do not block each other", async () => {
    const right = await db.company.create({ data: { tenantId: 1, name: `${MARK} Jó Kft.` } });
    for (let i = 0; i < 6; i++) {
      const { leadId } = await ordered({ template: "demo", netHuf: 0 });
      const form = new FormData();
      form.set("companyId", String(right.id));
      const [a, b] = await Promise.all([leads.updateLead(leadId, form), leads.setLeadOutcomeAction(leadId, "lost", "timing")]);
      expect([a, b]).toMatchObject([{ success: true }, { success: true }]);
    }
  });

  it("a yes counts in the weekly report, a demo does not count as the job", async () => {
    const { getWeeklyReport } = await import("@/lib/reports/weekly");
    const total = async () => (await getWeeklyReport(1, { from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) })).revenue.total;
    const before = await total();
    await ordered();
    await ordered({ template: "demo", netHuf: 0 }, await lead());
    const after = await total();
    expect({ converted: after.converted - before.converted, value: after.convertedValue - before.convertedValue, won: after.won - before.won }).toEqual({ converted: 1, value: 480_000, won: 1 });
  });

  it("moves the old orders over once: the sale is accepted, the job is where it was, and nothing is lost", async () => {
    const at = (d: number) => new Date(Date.now() - d * DAY);
    const old = async (status: string, o: { signed?: boolean; invoiced?: boolean; byHand?: boolean; template?: string; outcome?: string } = {}) => {
      const won = status === "won";
      const l = await lead({ status, outcome: o.outcome ?? (won ? "won" : "open"), closedAt: won ? at(1) : null, nextDue: won ? null : at(-3) });
      const q = await db.quote.create({ data: { tenantId: 1, companyId, leadId: l.id, title: MARK, quoteNumber: `IT-${l.id}`, status: "accepted", acceptedAt: at(9), createdAt: at(12), template: o.template ?? "big_service", netAmount: 300_000 } });
      const say = (fromStatus: string, toStatus: string, event: string, d: number) => db.leadStatusHistory.create({ data: { tenantId: 1, leadId: l.id, fromStatus, toStatus, event, at: at(d) } });
      if (!o.byHand) await say("offer_sent", "ordered", "offer_accepted", 9);
      if (o.signed) await say("ordered", "ordered", "work_completed", 5);
      if (o.invoiced) await say("ordered", "ordered", "invoice_sent", 4);
      if (won) await say(o.byHand ? "offer_sent" : "ordered", "won", "order_won", 1);
      return { id: l.id, quoteId: q.id };
    };
    const fresh = await old("ordered"), invoiced = await old("ordered", { signed: true, invoiced: true }), paid = await old("won", { signed: true, invoiced: true });
    const lost = await lead({ status: "lost", outcome: "lost", nextDue: null });
    const booked = await visit(fresh.id, null, 6);
    const followUp = await db.task.create({ data: { tenantId: 1, companyId, leadId: fresh.id, title: "Időpont", type: "call", status: "created", setMembership: ["w2_lifecycle"] } });
    const agreed = await db.task.create({ data: { tenantId: 1, companyId, leadId: fresh.id, title: "Ütemezett hívás", type: "call", status: "created", setMembership: ["callback"] } });
    const run = async () => (await db.$queryRaw<{ n: number }[]>`SELECT "carry_over_works"() AS n`)[0].n;
    expect(await run()).toBeGreaterThanOrEqual(3);
    const of = (leadId: number) => db.work.findMany({ where: { leadId } });
    expect(await of(fresh.id)).toMatchObject([{ quoteId: fresh.quoteId, kind: "service", acceptedVia: "before", doneAt: null, nextDue: expect.any(Date) }]);
    expect(await of(invoiced.id)).toMatchObject([{ doneAt: expect.any(Date), invoicedAt: expect.any(Date), paidAt: null, nextDue: expect.any(Date) }]);
    expect(await of(paid.id)).toMatchObject([{ doneAt: expect.any(Date), paidAt: expect.any(Date), nextDue: null }]);
    expect(await of(lost.id)).toEqual([]);
    for (const { id } of [fresh, invoiced, paid]) expect(await get(id)).toMatchObject({ status: "won", outcome: "won" });
    expect(await db.task.findUniqueOrThrow({ where: { id: booked.id } })).toMatchObject({ workId: (await of(fresh.id))[0].id, status: "created" });
    expect(await db.task.findUniqueOrThrow({ where: { id: followUp.id } })).toMatchObject({ status: "cancelled" });
    expect(await db.task.findUniqueOrThrow({ where: { id: agreed.id } })).toMatchObject({ status: "created" });
    expect(await run()).toBe(0);

    // The ones the old rules left in a state of their own.
    const demo = await old("ordered", { template: "demo" }), held = await old("ordered", { template: "demo", signed: true });
    const demoDay = await visit(demo.id, null, 4, "single_machine_demo");
    const byHand = await old("won", { byHand: true });
    const repriced = await old("ordered", { signed: true });
    await db.leadDocument.create({ data: { tenantId: 1, leadId: repriced.id, kind: "completion", number: `IT-TI-${repriced.id}`, createdAt: at(5), data: { kind: "completion", scopeChange: { text: "Két hely elmaradt", newNetHuf: 210_000 } } } });
    const ticked = await old("ordered", { signed: true });
    await db.task.create({ data: { tenantId: 1, companyId, leadId: ticked.id, title: "Számla kiállítása (TI-1)", type: "internal", status: "done", completedAt: at(4) } });
    const torn = await old("ordered", { outcome: "lost" });
    // An offer that went out next to the demo stays an offer of this round.
    const main = await db.quote.create({ data: { tenantId: 1, companyId, leadId: demo.id, title: MARK, quoteNumber: `IT-M-${demo.id}`, status: "sent", sentAt: at(8), createdAt: at(8), template: "big_service", netAmount: 480_000 } });
    expect(await run()).toBe(5);
    expect(await of(demo.id)).toMatchObject([{ kind: "demo", doneAt: null }]);
    expect(await get(demo.id)).toMatchObject({ status: "demo_booked", outcome: "open", closedAt: null, nextAction: expect.any(String), nextDue: demoDay.startsAt });
    expect(await db.task.findUniqueOrThrow({ where: { id: demoDay.id } })).toMatchObject({ workId: (await of(demo.id))[0].id });
    expect(await get(held.id)).toMatchObject({ status: "demo_done", outcome: "open", nextAction: expect.any(String), nextDue: expect.any(Date) });
    expect(await of(byHand.id)).toMatchObject([{ doneAt: null, paidAt: null, nextDue: expect.any(Date) }]); // nobody ever said it was done
    expect(Number((await of(repriced.id))[0].netAmount)).toBe(210_000);
    expect(await of(ticked.id)).toMatchObject([{ invoicedAt: expect.any(Date), paidAt: null }]);
    expect(await of(torn.id)).toEqual([]); // two answers in one row: a person decides
    expect(await get(torn.id)).toMatchObject({ status: "ordered", outcome: "lost" });
    expect(await run()).toBe(0);
    const { jobOffers, jobStart } = await import("@/lib/leads/deal");
    expect((await jobOffers(db, 1, demo.id, await jobStart(db, 1, demo.id))).out).toMatchObject({ id: main.id });
    expect(await step((await of(demo.id))[0].id, { do: "cancel", reason: "Mégsem kérik a demót" })).toEqual({ success: true });
    expect(await get(demo.id)).toMatchObject({ status: "offer_sent", outcome: "open" });
  });
});
