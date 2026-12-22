// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** One tap on Régi ügyfelek against a real local database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Hívás";

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => {
    const { userId } = await getActor();
    return userId == null ? { error: "NOT_A_CRM_USER" } : { tenantId, userId, actor: "user" as const };
  },
  getActor,
}));

describe.skipIf(!enabled)("logPastCall (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logPastCall: (typeof import("@/app/actions/past-calls"))["logPastCall"];
  let userId: number;
  let companyId: number;
  let contactId: number;
  let personId: number;

  async function clean() {
    const own = { company: { name: { startsWith: MARK } } };
    await db.task.deleteMany({ where: own });
    await db.interaction.deleteMany({ where: own });
    await db.leadStatusHistory.deleteMany({ where: { lead: own } });
    await db.lead.deleteMany({ where: own });
    await db.contact.deleteMany({ where: own });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.suppression.deleteMany({ where: { email: { endsWith: "@it-hivas.test" } } });
    await db.user.deleteMany({ where: { email: "it-hivas@example.test" } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ logPastCall } = await import("@/app/actions/past-calls"));
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: "it-hivas@example.test", passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.`, pipelineStatus: "8" } })).id;
    personId = (await db.person.create({ data: { tenantId: 1, firstName: "Anna", lastName: MARK, email: "Anna@it-hivas.test" } })).id;
    contactId = (await db.contact.create({ data: { tenantId: 1, companyId, personId, phone: "+36300000001" } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const calls = () => db.interaction.findMany({ where: { companyId, type: "call" }, select: { outcome: true, notes: true, leadId: true, personId: true, userId: true } });
  const status = async () => (await db.company.findUniqueOrThrow({ where: { id: companyId } })).pipelineStatus;

  it("writes nothing without a CRM user", async () => {
    getActor.mockResolvedValue({ userId: null, email: null });
    expect(await logPastCall({ companyId, contactId, outcome: "reached" })).toHaveProperty("error");
    expect(await calls()).toEqual([]);
  });

  it("a wrong number is logged but does not junk a paying customer", async () => {
    expect(await logPastCall({ companyId, contactId, outcome: "bad_number" })).toMatchObject({ success: true, leadId: null });
    expect(await calls()).toEqual([{ outcome: "bad_number", notes: "Rossz szám", leadId: null, personId, userId }]);
    expect(await status()).toBe("8");
  });

  it("'van munka' opens one lead with company, contact and the offer as the next step, and reuses it", async () => {
    const r = await logPastCall({ companyId, contactId, outcome: "work" });
    const leads = await db.lead.findMany({ where: { companyId } });
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ contactId, assignedToId: userId, status: "qualified", outcome: "open", nextAction: "Ajánlat összeállítása és kiküldése" });
    expect(leads[0].nextDue).not.toBeNull();
    expect(r).toMatchObject({ leadId: leads[0].id });
    expect((await calls())[0]).toMatchObject({ outcome: "wants", leadId: leads[0].id });
    expect(await db.task.count({ where: { leadId: leads[0].id, status: "created", assignedToId: userId } })).toBe(1);
    // The person on the contact is linked, not copied.
    expect(await db.person.count({ where: { lastName: MARK } })).toBe(1);

    expect(await logPastCall({ companyId, contactId, outcome: "work" })).toMatchObject({ leadId: leads[0].id });
    expect(await db.lead.count({ where: { companyId } })).toBe(1);
  });

  it("'ne keressük' lists the contact's address, also when it is already listed", async () => {
    for (let i = 0; i < 2; i++) {
      expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, suppressed: true });
    }
    expect(await db.suppression.count({ where: { email: "anna@it-hivas.test", channel: "phone" } })).toBe(1);
    expect(await status()).toBe("4");
  });

  it("'ne keressük' without a usable address says so, and never lists a whole domain", async () => {
    await db.person.update({ where: { id: personId }, data: { email: "@it-hivas.test" } });
    expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, suppressed: false });
    expect(await db.suppression.count({ where: { domain: "it-hivas.test" } })).toBe(0);
    expect((await calls())[0].outcome).toBe("not_interested");
  });

  it("refuses a contact of another company and logs nothing", async () => {
    const other = await db.company.create({ data: { tenantId: 1, name: `${MARK} Másik Kft.` } });
    expect(await logPastCall({ companyId: other.id, contactId, outcome: "work" })).toHaveProperty("error");
    expect(await db.lead.count({ where: { companyId: other.id } })).toBe(0);
  });
});
