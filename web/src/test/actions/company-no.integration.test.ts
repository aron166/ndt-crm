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

  it("does not ask about a running order, after another result, or when a next call was agreed", async () => {
    const ordered = await lead("ordered");
    await recordCall({ companyId, outcome: "not_interested" });
    expect(await asked(ordered.id)).toEqual([]);
    await db.lead.update({ where: { id: ordered.id }, data: { status: "contacting" } });
    await recordCall({ companyId, outcome: "no_answer" });
    await recordCall({ companyId, outcome: "not_interested", followupDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) });
    expect(await asked(ordered.id)).toEqual([]);
  });
});
