// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** One tap on a call result is one call, however often it is sent. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Egy koppintás";
const EMAIL = "it-egy-koppintas@example.test";
const TAP = "0b7c2c1e-52b5-4c56-9a3e-0c6f5b0f6a11";

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => ({ tenantId, userId: (await getActor()).userId, actor: "user" as const }),
  getActor,
}));

describe.skipIf(!enabled)("a one-tap call result sent twice (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logLeadCall: (typeof import("@/app/actions/leads"))["logLeadCall"];
  let userId: number, companyId: number;
  const mine = { company: { name: MARK } };
  async function clean() {
    await db.task.deleteMany({ where: mine });
    await db.interaction.deleteMany({ where: mine });
    await db.leadStatusHistory.deleteMany({ where: { lead: mine } });
    await db.lead.deleteMany({ where: mine });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: EMAIL } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ logLeadCall } = await import("@/app/actions/leads"));
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: EMAIL, passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const lead = () => db.lead.create({ data: { tenantId: 1, companyId, assignedToId: userId, status: "contacting", nextAction: "Hívás", nextDue: new Date(Date.now() - 1000) } });
  const calls = (leadId: number) => db.interaction.count({ where: { leadId, type: "call" } });

  it.each(["no_answer", "wrong_number"])("%s: the repeat says saved and changes nothing", async (outcome) => {
    const { id } = await lead();
    const send = () => logLeadCall(id, { outcome, note: "Hívás", tapId: TAP });
    const first = await send();
    expect(first).toMatchObject({ success: true });
    const after = await db.lead.findUniqueOrThrow({ where: { id } });
    expect(await send()).toMatchObject({ success: true, repeated: true, interactionId: (first as { interactionId: number }).interactionId });
    expect(await calls(id)).toBe(1);
    expect(await db.lead.findUniqueOrThrow({ where: { id } })).toEqual(after);
  });
  it("also when both arrive at the same moment", async () => {
    const { id } = await lead();
    const both = await Promise.all([1, 2].map(() => logLeadCall(id, { outcome: "no_answer", note: "Hívás", tapId: TAP })));
    for (const r of both) expect(r).toMatchObject({ success: true });
    expect(await calls(id)).toBe(1);
    expect((await db.lead.findUniqueOrThrow({ where: { id } })).attempts).toBe(1);
  });
  it("another tap is another call, and an id used on one lead does not hide a call on another", async () => {
    const [a, b] = [await lead(), await lead()];
    await logLeadCall(a.id, { outcome: "no_answer", note: "Hívás", tapId: TAP });
    await logLeadCall(a.id, { outcome: "no_answer", note: "Hívás", tapId: "11111111-52b5-4c56-9a3e-0c6f5b0f6a11" });
    expect(await calls(a.id)).toBe(2);
    expect(await logLeadCall(b.id, { outcome: "no_answer", note: "Hívás", tapId: TAP })).toMatchObject({ success: true });
    expect(await calls(b.id)).toBe(1);
  });
});
