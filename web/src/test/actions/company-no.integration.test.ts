// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** "Nem érdekli" logged on a company reaches its open lead. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Céges nem";
const EMAIL = "it-ceges-nem@example.test";
const SLUG = "it-ceges-nem";

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => ({ tenantId, userId: (await getActor()).userId, actor: "user" as const }),
  getActor,
}));

describe.skipIf(!enabled)("a no logged on a company with an open lead (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let recordCall: (typeof import("@/app/actions/outreach"))["recordCall"];
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let userId: number, companyId: number;
  const mine = { company: { name: MARK } };
  async function clean() {
    await db.task.deleteMany({ where: mine });
    await db.campaign.deleteMany({ where: { slug: SLUG } });
    await db.interaction.deleteMany({ where: mine });
    await db.leadProposal.deleteMany({ where: { lead: mine } });
    await db.lead.deleteMany({ where: mine });
    await db.contact.deleteMany({ where: mine });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: EMAIL } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ recordCall } = await import("@/app/actions/outreach"));
    ({ getToday } = await import("@/app/(app)/_today/queries"));
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: EMAIL, passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const lead = (status: string, contactId?: number) => db.lead.create({ data: { tenantId: 1, companyId, contactId, assignedToId: userId, subject: MARK, status, nextAction: "Hívás", nextDue: new Date(Date.now() - 86_400_000) } });
  const asked = (leadId: number) => db.leadProposal.findMany({ where: { leadId, status: "pending" }, select: { toStatus: true, reason: true, note: true } });

  it.each([false, true])("asks on Ma whether to close the lead (in a campaign: %s)", async (campaign) => {
    const { id } = await lead("contacting");
    if (campaign) {
      const c = await db.campaign.create({ data: { tenantId: 1, slug: SLUG, name: MARK, status: "running", steps: { create: { tenantId: 1, position: 1, channel: "call", waitDays: 0 } } } });
      await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId, state: "queued", stepPosition: 1 } });
    }
    expect(await recordCall({ companyId, outcome: "not_interested", notes: "Van már gépük" })).toMatchObject({ success: true });
    expect(await asked(id)).toEqual([{ toStatus: "lost", reason: "no_need", note: "Van már gépük" }]);
    expect((await getToday(userId, new Date(), true)).checks.map((c) => c.id)).toContain(id);
    expect((await db.lead.findUniqueOrThrow({ where: { id } })).outcome).toBe("open"); // a person closes it
  });

  it("the no of one person is about their own lead, not a colleague's newer one", async () => {
    const [a, b] = await Promise.all(["Anna", "Béla"].map(async (firstName) => {
      const p = await db.person.create({ data: { tenantId: 1, firstName, lastName: MARK } });
      return db.contact.create({ data: { tenantId: 1, companyId, personId: p.id } });
    }));
    const hers = await lead("contacting", a.id);
    const his = await lead("contacting", b.id);
    const call = await db.task.create({ data: { tenantId: 1, companyId, leadId: his.id, title: MARK, type: "call", status: "created" } });
    expect(await recordCall({ companyId, personId: a.personId, outcome: "not_interested", notes: "Nem kell" })).toMatchObject({ success: true });
    expect(await asked(hers.id)).toHaveLength(1);
    expect(await asked(his.id)).toEqual([]);
    expect((await db.task.findUniqueOrThrow({ where: { id: call.id } })).status).toBe("created");
  });

  describe("the called person has no lead, a colleague does", () => {
    const TODAY = new Date(Date.now() - 60_000);
    let anna: number, annaContact: number, his: number, agreed: number;
    beforeEach(async () => {
      const [a, b] = await Promise.all(["Anna", "Béla"].map(async (firstName) => {
        const p = await db.person.create({ data: { tenantId: 1, firstName, lastName: MARK } });
        return db.contact.create({ data: { tenantId: 1, companyId, personId: p.id } });
      }));
      [anna, annaContact] = [a.personId, a.id];
      his = (await lead("contacting", b.id)).id;
      await db.lead.update({ where: { id: his }, data: { nextDue: TODAY, nextAction: "Visszahívás" } });
      agreed = (await db.task.create({ data: { tenantId: 1, companyId, leadId: his, title: "Ütemezett hívás: Béla", type: "call", status: "created", dueDate: TODAY, setMembership: ["callback"] } })).id;
    });
    const campaign = async () => {
      const c = await db.campaign.create({ data: { tenantId: 1, slug: SLUG, name: MARK, status: "running", steps: { create: { tenantId: 1, position: 1, channel: "call", waitDays: 0 } } } });
      await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId, personId: anna, state: "queued", stepPosition: 1 } });
    };
    const untouched = async () => {
      expect(await db.lead.findUniqueOrThrow({ where: { id: his } })).toMatchObject({ status: "contacting", outcome: "open", attempts: 0, nextAction: "Visszahívás", nextDue: TODAY });
      expect(await db.task.findUniqueOrThrow({ where: { id: agreed } })).toMatchObject({ status: "created", dueDate: TODAY });
      expect(await asked(his)).toEqual([]);
      expect(await db.interaction.count({ where: { leadId: his } })).toBe(0);
      expect(await db.interaction.count({ where: { companyId, personId: anna, type: "call" } })).toBe(1);
    };

    it.each(["not_interested", "no_answer", "interested", "wants", "bad_number"])("%s: his lead and agreed call stay as they are", async (outcome) => {
      expect(await recordCall({ companyId, personId: anna, outcome })).toMatchObject({ success: true });
      await untouched();
    });

    it.each([true, false])("nor when a campaign calls the person (named: %s)", async (named) => {
      await campaign();
      expect(await recordCall({ companyId, ...(named ? { personId: anna } : {}), outcome: "no_answer" })).toMatchObject({ success: true });
      await untouched();
    });

    it("who says yes in a campaign gets a lead of their own", async () => {
      await campaign();
      expect(await recordCall({ companyId, personId: anna, outcome: "wants" })).toMatchObject({ success: true });
      await untouched();
      expect(await db.lead.findMany({ where: { companyId, id: { not: his } }, select: { contactId: true, status: true } })).toEqual([{ contactId: annaContact, status: "qualified" }]);
    });

    it("the campaign member nobody spoke to gets none when the colleague says yes", async () => {
      await campaign();
      const { personId } = await db.contact.findFirstOrThrow({ where: { leads: { some: { id: his } } } });
      await recordCall({ companyId, personId, outcome: "wants" });
      expect(await db.lead.count({ where: { companyId } })).toBe(1);
    });

    it("a lead with nobody on it still gets the call", async () => {
      await db.lead.update({ where: { id: his }, data: { contactId: null, people: { deleteMany: {} } } });
      await recordCall({ companyId, personId: anna, outcome: "not_interested" });
      expect(await asked(his)).toHaveLength(1);
    });
  });

  it("does not ask about a sale that was won, after another result, or when a next call was agreed", async () => {
    const ordered = await lead("won");
    await db.lead.update({ where: { id: ordered.id }, data: { outcome: "won" } });
    await recordCall({ companyId, outcome: "not_interested" });
    expect(await asked(ordered.id)).toEqual([]);
    await db.lead.update({ where: { id: ordered.id }, data: { status: "contacting", outcome: "open" } });
    await recordCall({ companyId, outcome: "no_answer" });
    await recordCall({ companyId, outcome: "not_interested", followupDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) });
    expect(await asked(ordered.id)).toEqual([]);
  });

  describe("nobody answered", () => {
    const get = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
    const tomorrow = () => new Date(Date.now() + 12 * 3_600_000);

    it.each(["contacting", "offer_sent", "qualified", "recall"])("the lead in %s is due on a later day, with its step", async (status) => {
      const { id } = await lead(status);
      if (status === "recall") await db.lead.update({ where: { id }, data: { recallDate: new Date(Date.now() - 86_400_000) } });
      const call = await db.task.create({ data: { tenantId: 1, companyId, leadId: id, title: "Hívás: Teszt", type: "call", status: "created", dueDate: new Date(Date.now() - 86_400_000), setMembership: ["w2_lifecycle"] } });
      expect(await recordCall({ companyId, outcome: "no_answer" })).toMatchObject({ success: true });
      const after = await get(id);
      expect(after).toMatchObject({ status, nextAction: "Hívás" });
      expect(after.nextDue!.getTime()).toBeGreaterThan(tomorrow().getTime());
      if (status === "recall") expect(after.recallDate).toEqual(after.nextDue);
      expect(await db.task.findUniqueOrThrow({ where: { id: call.id } })).toMatchObject({ status: "created", dueDate: after.nextDue });
      expect((await getToday(userId, new Date())).leads.map((l) => l.id)).not.toContain(id);
    });

    it("also when the call belongs to a campaign", async () => {
      const { id } = await lead("contacting");
      const c = await db.campaign.create({ data: { tenantId: 1, slug: SLUG, name: MARK, status: "running", steps: { create: { tenantId: 1, position: 1, channel: "call", waitDays: 0 } } } });
      await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId, state: "queued", stepPosition: 1 } });
      expect(await recordCall({ companyId, outcome: "no_answer" })).toMatchObject({ success: true });
      const after = await get(id);
      expect(after.attempts).toBe(1);
      expect(after.nextDue!.getTime()).toBeGreaterThan(tomorrow().getTime());
    });

    it("a later date stands, and a next call typed with the result wins", async () => {
      const { id } = await lead("offer_sent");
      const later = new Date(Date.now() + 9 * 86_400_000);
      await db.lead.update({ where: { id }, data: { nextDue: later } });
      await recordCall({ companyId, outcome: "no_answer" });
      expect((await get(id)).nextDue).toEqual(later);
      const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
      await recordCall({ companyId, outcome: "no_answer", followupDate: day });
      expect(await get(id)).toMatchObject({ nextAction: "Visszahívás", nextDue: new Date(day) });
    });

    it("the call and the lead's date are saved together or not at all, so a second tap logs it once", async () => {
      const { id } = await lead("offer_sent");
      await db.$executeRawUnsafe(`CREATE FUNCTION it_company_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = ${id} THEN RAISE EXCEPTION 'refused by the test'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER it_company_refuse BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION it_company_refuse()`);
      try { await expect(recordCall({ companyId, outcome: "no_answer" })).rejects.toThrow(); }
      finally {
        await db.$executeRawUnsafe(`DROP TRIGGER it_company_refuse ON leads`);
        await db.$executeRawUnsafe(`DROP FUNCTION it_company_refuse()`);
      }
      expect(await db.interaction.count({ where: { companyId } })).toBe(0);
      expect(await recordCall({ companyId, outcome: "no_answer" })).toMatchObject({ success: true });
      expect(await db.interaction.count({ where: { companyId } })).toBe(1);
    });
  });
});
