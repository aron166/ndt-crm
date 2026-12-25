// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A parked lead that agreed a call stays parked until that day. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Parkolt";
const EMAIL = "it-parkolt@example.test";
const DAY = 86_400_000;

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => ({ tenantId, userId: (await getActor()).userId, actor: "user" as const }),
  getActor,
}));

describe.skipIf(!enabled)("a call agreed with a parked lead (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logLeadCallOutcome: (typeof import("@/lib/leads/service"))["logLeadCallOutcome"];
  let scheduleCallback: (typeof import("@/lib/leads/callback"))["scheduleCallback"];
  let runLifecycleSweep: (typeof import("@/lib/leads/lifecycle-sweep"))["runLifecycleSweep"];
  let recordCall: (typeof import("@/app/actions/outreach"))["recordCall"];
  let own: number; // a tenant of its own: the sweep moves every due lead of its tenant

  const mine = { company: { name: MARK } };
  async function clean() {
    await db.task.deleteMany({ where: mine });
    await db.interaction.deleteMany({ where: mine });
    await db.campaignEvent.deleteMany({ where: { campaign: { slug: "it-parkolt" } } });
    await db.campaignMember.deleteMany({ where: { campaign: { slug: "it-parkolt" } } });
    await db.campaign.deleteMany({ where: { slug: "it-parkolt" } });
    await db.leadStatusHistory.deleteMany({ where: { lead: mine } });
    await db.lead.deleteMany({ where: mine });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: EMAIL } });
    await db.tenant.deleteMany({ where: { slug: "it-parkolt" } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ logLeadCallOutcome } = await import("@/lib/leads/service"));
    ({ scheduleCallback } = await import("@/lib/leads/callback"));
    ({ runLifecycleSweep } = await import("@/lib/leads/lifecycle-sweep"));
    ({ recordCall } = await import("@/app/actions/outreach"));
  });
  beforeEach(async () => {
    await clean();
    own = (await db.tenant.create({ data: { name: MARK, slug: "it-parkolt" } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  /** Parked until earlier today, twice given up as unreachable: the sweep would close it on its recall date. */
  async function parked(tenantId: number) {
    const userId = (await db.user.create({ data: { tenantId, name: MARK, email: EMAIL, passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    const companyId = (await db.company.create({ data: { tenantId, name: MARK } })).id;
    const was = new Date(Date.now() - 3_600_000);
    const lead = await db.lead.create({
      data: { tenantId, companyId, assignedToId: userId, status: "recall", recallReason: "unreachable", recallDate: was, nextDue: was, nextAction: "Visszahívás", statusEnteredAt: new Date(Date.now() - 60 * DAY) },
    });
    for (let i = 0; i < 2; i++) await db.leadStatusHistory.create({ data: { tenantId, leadId: lead.id, fromStatus: "contacting", toStatus: "recall", event: "attempts_exhausted", at: was } });
    return { id: lead.id, companyId, userId };
  }
  const get = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });

  async function staysUntil(tenantId: number, id: number, due: Date) {
    expect(await get(id)).toMatchObject({ status: "recall", nextDue: due, recallDate: due });
    await runLifecycleSweep(tenantId, new Date(Date.now() + DAY));
    expect(await get(id)).toMatchObject({ status: "recall", outcome: "open" });
    await runLifecycleSweep(tenantId, new Date(due.getTime() + 60_000));
    expect(await get(id)).toMatchObject({ status: "contacting", outcome: "open" }); // the agreed day: call them
  }

  it("agreed on the lead page after a call", async () => {
    const { id, userId } = await parked(own);
    const due = new Date(Date.now() + 30 * DAY);
    expect(await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Egy hónap múlva", callbackAt: due }, { tenantId: own, userId, actor: "user" })).toMatchObject({ success: true });
    await staysUntil(own, id, due);
  });

  it("scheduled from the lead page", async () => {
    const { id, userId } = await parked(own);
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(new Date(Date.now() + 30 * DAY));
    const r = await scheduleCallback(own, id, { date, time: "10:30" }, undefined, userId);
    if ("error" in r) throw new Error(r.error);
    await staysUntil(own, id, (await db.task.findUniqueOrThrow({ where: { id: r.taskId } })).dueDate!);
  });

  it.each([false, true])("logged on the company with a follow-up date (in a campaign: %s)", async (campaign) => {
    const { id, companyId } = await parked(1);
    if (campaign) {
      const c = await db.campaign.create({ data: { tenantId: 1, slug: "it-parkolt", name: MARK, status: "running", steps: { create: { tenantId: 1, position: 1, channel: "call", waitDays: 0 } } } });
      await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId, state: "queued", stepPosition: 1 } });
    }
    const day = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
    expect(await recordCall({ companyId, outcome: "no_answer", followupDate: day })).toMatchObject({ success: true, taskCreated: true });
    const due = new Date(day);
    expect(await get(id)).toMatchObject({ status: "recall", nextDue: due, recallDate: due });
  });

  it("a lead that is not parked gets no recall date", async () => {
    const { id, userId } = await parked(own);
    await db.lead.update({ where: { id }, data: { status: "qualified", recallDate: null, recallReason: null } });
    const due = new Date(Date.now() + 5 * DAY);
    await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Később", callbackAt: due }, { tenantId: own, userId, actor: "user" });
    expect(await get(id)).toMatchObject({ status: "qualified", nextDue: due, recallDate: null, recallReason: null });
  });
});
