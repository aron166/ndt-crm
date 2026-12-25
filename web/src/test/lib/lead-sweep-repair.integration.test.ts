// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A new lead whose set-up failed at intake is repaired by the morning sweep. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "it-sweep-repair";
const DAY = 86_400_000;

const reportError = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError }));

describe.skipIf(!enabled)("the morning sweep on leads nobody owns (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let runLifecycleSweep: (typeof import("@/lib/leads/lifecycle-sweep"))["runLifecycleSweep"];
  let tenantId: number, peter: number, aron: number;

  async function clean() {
    const mine = { tenant: { slug: MARK } };
    await db.task.deleteMany({ where: mine });
    await db.leadStatusHistory.deleteMany({ where: { lead: mine } });
    await db.lead.deleteMany({ where: mine });
    await db.user.deleteMany({ where: mine });
    await db.tenant.deleteMany({ where: { slug: MARK } });
  }
  const hosts = (demoHosts: object) => db.tenant.update({ where: { id: tenantId }, data: { settings: { demoHosts } } });
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ runLifecycleSweep } = await import("@/lib/leads/lifecycle-sweep"));
  });
  beforeEach(async () => {
    reportError.mockClear();
    await clean();
    tenantId = (await db.tenant.create({ data: { name: MARK, slug: MARK } })).id;
    const user = (n: number) => db.user.create({ data: { tenantId, name: MARK, email: `${MARK}-${n}@example.test`, passwordHash: "x" } });
    [peter, aron] = [(await user(1)).id, (await user(2)).id];
    await hosts({ peter, aron });
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const lead = (data: { status: string; createdAt?: Date; recallDate?: Date }) => db.lead.create({ data: { tenantId, subject: MARK, ...data } });
  const get = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
  const calls = (leadId: number) => db.task.findMany({ where: { leadId, type: "call", status: "created" }, select: { assignedToId: true, title: true } });

  it("a day-old new lead with no owner and no date gets both, and its first call", async () => {
    const { id } = await lead({ status: "new", createdAt: new Date(Date.now() - 5 * DAY) });
    expect(await runLifecycleSweep(tenantId)).toMatchObject({ started: 1, slaEscalated: 1, errors: 0 });
    const after = await get(id);
    expect(after).toMatchObject({ status: "new", assignedToId: peter, nextAction: expect.any(String) });
    expect(after.nextDue).not.toBeNull();
    expect((await calls(id)).find((t) => t.title.startsWith("Első hívás"))).toMatchObject({ assignedToId: peter });
    // The next morning nothing is started twice.
    expect(await runLifecycleSweep(tenantId)).toMatchObject({ started: 0, slaEscalated: 0, errors: 0 });
  });

  it("a lead that came in this minute is left to its intake", async () => {
    const { id } = await lead({ status: "new" });
    expect(await runLifecycleSweep(tenantId)).toMatchObject({ started: 0 });
    expect(await calls(id)).toEqual([]);
  });

  it("a parked lead nobody owns wakes on its date", async () => {
    const { id } = await lead({ status: "recall", recallDate: new Date(Date.now() - 1000) });
    expect(await runLifecycleSweep(tenantId)).toMatchObject({ recallWoken: 1, errors: 0 });
    expect(await get(id)).toMatchObject({ status: "contacting", assignedToId: peter });
  });

  it("without the first host the second one owns it", async () => {
    await hosts({ aron });
    const { id } = await lead({ status: "new", createdAt: new Date(Date.now() - 5 * DAY) });
    await runLifecycleSweep(tenantId);
    expect(await get(id)).toMatchObject({ assignedToId: aron });
  });

  it("with nobody to give it to, the lead still gets a date and a call, and the refusal is reported", async () => {
    await hosts({});
    const { id } = await lead({ status: "new", createdAt: new Date(Date.now() - 5 * DAY) });
    const parked = await lead({ status: "recall", recallDate: new Date(Date.now() - 1000) });
    expect(await runLifecycleSweep(tenantId)).toMatchObject({ started: 1, errors: 2 });
    expect((await get(id)).nextDue).not.toBeNull();
    expect(await calls(id)).toHaveLength(1);
    expect(reportError.mock.calls.map((c) => [c[0], c[2]])).toEqual([["leads.sweep.refused", { leadId: id }], ["leads.sweep.refused", { leadId: parked.id }]]);
  });
});
