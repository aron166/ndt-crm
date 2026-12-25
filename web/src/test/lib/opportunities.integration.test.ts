// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The people of an opportunity on a real database: who the main contact is, for a company and for a private person, by the new
 * screens and by the older code that only knows leads.contact_id. Skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const DAY = 86_400_000;
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));

describe.skipIf(!enabled)("opportunities (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let people: typeof import("@/lib/opportunities/people");
  let open: (typeof import("@/lib/opportunities/open"))["openOpportunity"];
  let list: (typeof import("@/lib/opportunities/list"))["opportunitiesOf"];
  let service: typeof import("@/lib/leads/service");
  let hot: typeof import("@/lib/leads/hot-reply");
  let tenantId: number, other: number, userId: number, companyId: number;
  const p: Record<"anna" | "bela" | "kata", number> = { anna: 0, bela: 0, kata: 0 };
  const contact: Record<"anna" | "bela", number> = { anna: 0, bela: 0 };
  let ctx: { tenantId: number; userId: number };

  const next = { nextAction: "Call about the drawings", nextDue: new Date(Date.now() + 2 * DAY).toISOString() };
  const make = async (o: object) => {
    const res = await open(ctx, { title: "Slab survey", ...next, ...o });
    if ("error" in res) throw new Error(res.error);
    return res.leadId;
  };
  const on = (leadId: number) => people.peopleOn(tenantId, leadId);
  const contactOf = async (id: number) => (await db.lead.findUniqueOrThrow({ where: { id }, select: { contactId: true } })).contactId;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    people = await import("@/lib/opportunities/people");
    ({ openOpportunity: open } = await import("@/lib/opportunities/open"));
    ({ opportunitiesOf: list } = await import("@/lib/opportunities/list"));
    service = await import("@/lib/leads/service");
    hot = await import("@/lib/leads/hot-reply");
    tenantId = (await db.tenant.create({ data: { name: "IT Lehetoseg", slug: `it-opp-${Date.now()}` } })).id;
    other = (await db.tenant.create({ data: { name: "IT Masik", slug: `it-opp-b-${Date.now()}` } })).id;
    userId = (await db.user.create({ data: { name: "IT Owner", email: `it-opp-${Date.now()}@x.test`, passwordHash: "x", tenantId } })).id;
    ctx = { tenantId, userId };
  });
  beforeEach(async () => {
    await db.lead.deleteMany({ where: { tenantId } });
    await db.contact.deleteMany({ where: { tenantId } });
    await db.person.deleteMany({ where: { tenantId } });
    await db.company.deleteMany({ where: { tenantId } });
    companyId = (await db.company.create({ data: { tenantId, name: "Minta Kft." } })).id;
    for (const [k, firstName] of [["anna", "Anna"], ["bela", "Béla"], ["kata", "Kata"]] as const) {
      p[k] = (await db.person.create({ data: { tenantId, firstName, lastName: "Teszt", email: `${k}@opp.example.test`, phone: "+36301110000" } })).id;
      if (k !== "kata") contact[k] = (await db.contact.create({ data: { tenantId, personId: p[k], companyId, role: "Engineer" } })).id;
    }
  });
  afterAll(async () => {
    if (!db) return;
    await db.lead.deleteMany({ where: { tenantId } });
    await db.tenant.deleteMany({ where: { id: { in: [tenantId, other] } } }).catch(() => undefined);
    await db.$disconnect();
  });

  it("opened from a company: it is mine, in Working, with a dated step, and the chosen person is the main contact in both places", async () => {
    const id = await make({ companyId, personId: p.anna, role: "decides", value: 500000 });
    const lead = await db.lead.findUniqueOrThrow({ where: { id }, include: { tasks: true, statusHistory: true } });
    expect(lead).toMatchObject({ status: "contacting", outcome: "open", assignedToId: userId, contactId: contact.anna, companyId, nextAction: next.nextAction });
    expect(lead.nextDue).toEqual(new Date(next.nextDue));
    expect(lead.tasks).toHaveLength(1);
    expect(lead.statusHistory.map((h) => h.event)).toEqual(["lead_created"]);
    expect(await on(id)).toEqual([expect.objectContaining({ personId: p.anna, title: "Engineer", roles: ["decides"], isMain: true })]);
  });

  it("two open at one company, each with its own person", async () => {
    const a = await make({ companyId, personId: p.anna }), b = await make({ companyId, personId: p.bela, title: "Rental" });
    expect((await list(tenantId, { companyId })).map((r) => [r.id, r.title, r.mainContact, r.kind])).toEqual([[b, "Rental", expect.stringContaining("Béla"), "working"], [a, "Slab survey", expect.stringContaining("Anna"), "working"]]);
    expect((await list(tenantId, { personId: p.anna })).map((r) => [r.id, r.isMain, r.roles])).toEqual([[a, true, ["asked"]]]);
  });

  it("a private person has one without a company, and a reply from their address finds it", async () => {
    const id = await make({ personId: p.kata });
    expect(await contactOf(id)).toBeNull();
    expect(await on(id)).toEqual([expect.objectContaining({ personId: p.kata, isMain: true })]);
    const found = await hot.openLeadsWithAddress(tenantId, ["KATA@opp.example.test"]);
    expect(found.map((l) => [l.id, l.contact?.personId])).toEqual([[id, p.kata]]);
  });

  it("refuses one with nobody, with a past date, and with somebody of another business", async () => {
    const foreign = (await db.person.create({ data: { tenantId: other, firstName: "X", lastName: "Y" } })).id;
    expect(await open(ctx, { title: "x", ...next })).toEqual({ error: "An opportunity needs a person or a company" });
    expect(await open(ctx, { title: "x", companyId, ...next, nextDue: new Date(Date.now() - 3 * DAY).toISOString() })).toEqual({ error: "The next step is in the past" });
    expect(await open(ctx, { title: "x", personId: foreign, ...next })).toEqual({ error: "Person not found" });
    expect(await db.lead.count({ where: { tenantId } })).toBe(0);
    const id = await make({ companyId, personId: p.anna });
    expect(await people.setPersonRoles(ctx, id, foreign, ["asked"])).toEqual({ error: "Person not found" });
    expect(await people.setMain({ tenantId: other, userId }, id, p.anna)).toEqual({ error: "Opportunity not found" });
    await expect(db.opportunityPerson.create({ data: { tenantId, leadId: id, personId: foreign, roles: ["asked"] } })).rejects.toThrow();
    await db.person.delete({ where: { id: foreign } });
  });

  it("the main contact changes hands, keeps a deciding role, and cannot be removed", async () => {
    const id = await make({ companyId, personId: p.anna });
    expect(await people.setPersonRoles(ctx, id, p.bela, ["on_site"])).toEqual({ success: true });
    expect(await people.removePerson(ctx, id, p.anna)).toHaveProperty("error");
    expect(await people.setPersonRoles(ctx, id, p.anna, ["pays"])).toHaveProperty("error");
    expect(await people.setMain(ctx, id, p.bela)).toEqual({ success: true });
    expect((await on(id)).map((x) => [x.personId, x.isMain, x.roles])).toEqual([[p.bela, true, ["asked", "on_site"]], [p.anna, false, ["asked"]]]);
    expect(await contactOf(id)).toBe(contact.bela);
    expect(await people.removePerson(ctx, id, p.anna)).toEqual({ success: true });
    expect(await on(id)).toHaveLength(1);
  });

  it("somebody from outside the company can be the main contact: the old company contact does not come back", async () => {
    const id = await make({ companyId, personId: p.anna });
    await people.setPersonRoles(ctx, id, p.kata, ["decides"]);
    await people.setMain(ctx, id, p.kata);
    expect(await contactOf(id)).toBeNull();
    expect((await on(id)).filter((x) => x.isMain).map((x) => x.personId)).toEqual([p.kata]);
  });

  it("older code that sets only contact_id moves the main contact too", async () => {
    const id = await make({ companyId });
    expect(await on(id)).toEqual([]);
    await db.lead.update({ where: { id }, data: { contactId: contact.bela } });
    await db.lead.update({ where: { id }, data: { contactId: contact.anna } });
    expect((await on(id)).map((x) => [x.personId, x.isMain])).toEqual([[p.anna, true], [p.bela, false]]);
    await db.lead.update({ where: { id }, data: { nextAction: "x" } });
    expect((await on(id)).filter((x) => x.isMain)).toHaveLength(1);
  });

  it("two people choosing at once leave exactly one main contact", async () => {
    const id = await make({ companyId, personId: p.kata });
    await people.setPersonRoles(ctx, id, p.anna, ["decides"]);
    await people.setPersonRoles(ctx, id, p.bela, ["asked"]);
    const all = await Promise.all([1, 2, 3].flatMap(() => [people.setMain(ctx, id, p.anna), people.setMain(ctx, id, p.bela)]));
    expect(all.every((r) => "success" in r)).toBe(true);
    const main = (await on(id)).filter((x) => x.isMain);
    expect(main).toHaveLength(1);
    expect(await contactOf(id)).toBe(main[0].personId === p.anna ? contact.anna : contact.bela);
  });

  it("the database itself refuses a second main contact, and a main contact who only pays", async () => {
    const id = await make({ companyId, personId: p.anna });
    await expect(db.opportunityPerson.create({ data: { tenantId, leadId: id, personId: p.bela, roles: ["asked"], isMain: true } })).rejects.toThrow();
    await expect(db.opportunityPerson.updateMany({ where: { leadId: id, personId: p.anna }, data: { roles: ["pays"] } })).rejects.toThrow();
    await expect(db.opportunityPerson.create({ data: { tenantId, leadId: id, personId: p.bela, roles: ["boss"] } })).rejects.toThrow();
  });

  it("lost opens again only with a reason, which stays in the history; a pause keeps the stage", async () => {
    const id = await make({ companyId, personId: p.anna });
    const me = { tenantId, userId, actor: "user" as const };
    expect(await service.setLeadOutcome(id, "lost", me, "price")).toMatchObject({ success: true });
    expect((await list(tenantId, { companyId }))[0]).toMatchObject({ kind: "lost", closed: true });
    expect(await service.setLeadOutcome(id, "open", me)).toEqual({ error: "Say why it opens again" });
    expect(await service.setLeadOutcome(id, "open", me, "They called back")).toMatchObject({ success: true });
    expect(await db.leadStatusHistory.findFirst({ where: { leadId: id, event: "lead_reopened" }, select: { note: true, actorUserId: true } })).toEqual({ note: "They called back", actorUserId: userId });
    const later = new Date(Date.now() + 30 * DAY);
    await db.lead.update({ where: { id }, data: { status: "recall", recallDate: later } });
    await db.leadStatusHistory.create({ data: { tenantId, leadId: id, fromStatus: "qualified", toStatus: "recall", event: "offer_expired" } });
    expect((await list(tenantId, { companyId }))[0]).toMatchObject({ kind: "qualified", closed: false, pausedUntil: later });
  });
});
