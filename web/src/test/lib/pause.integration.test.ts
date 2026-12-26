// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Paused until a date" on a real database: the stage stays, the opportunity leaves the daily list and comes back to that stage on
 * the date with a next step (V2 spec-changes, fix 3). Skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const DAY = 86_400_000;
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));

describe.skipIf(!enabled)("pause (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let service: typeof import("@/lib/leads/service");
  let pause: typeof import("@/lib/leads/pause");
  let sweep: (typeof import("@/lib/leads/lifecycle-sweep"))["runLifecycleSweep"];
  let standings: (typeof import("@/lib/opportunities/standing"))["standings"];
  let open: (typeof import("@/lib/opportunities/open"))["openOpportunity"];
  let tenantId: number, userId: number, companyId: number;
  let ctx: { tenantId: number; userId: number; actor: "user" };

  const inDays = (n: number) => new Date(Date.now() + n * DAY);
  /** An opportunity that was moved to `stage` by hand. */
  const at = async (stage: string) => {
    const res = await open(ctx, { title: "Slab survey", companyId, nextAction: "Call", nextDue: inDays(1).toISOString() });
    if ("error" in res) throw new Error(res.error);
    if (stage !== "contacting") {
      await db.lead.update({ where: { id: res.leadId }, data: { status: stage } });
      await db.leadStatusHistory.create({ data: { tenantId, leadId: res.leadId, fromStatus: "contacting", toStatus: stage, event: "test_setup" } });
      if (stage === "offer_sent") await db.quote.create({ data: { tenantId, leadId: res.leadId, companyId, title: "Slab survey", quoteNumber: `P-${res.leadId}`, status: "sent", sentAt: new Date(), netAmount: 100000, template: "big_service" } });
    }
    return res.leadId;
  };
  const lead = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
  const kind = async (id: number) => { const l = await lead(id); return (await standings(tenantId, [l])).get(id)!.kind; };
  const openTasks = (id: number) => db.task.findMany({ where: { leadId: id, status: { in: ["created", "in_progress"] } }, orderBy: { dueDate: "asc" } });

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    service = await import("@/lib/leads/service");
    pause = await import("@/lib/leads/pause");
    ({ runLifecycleSweep: sweep } = await import("@/lib/leads/lifecycle-sweep"));
    ({ standings } = await import("@/lib/opportunities/standing"));
    ({ openOpportunity: open } = await import("@/lib/opportunities/open"));
    tenantId = (await db.tenant.create({ data: { name: "IT Szunet", slug: `it-pause-${Date.now()}` } })).id;
    userId = (await db.user.create({ data: { name: "IT Owner", email: `it-pause-${Date.now()}@x.test`, passwordHash: "x", tenantId } })).id;
    ctx = { tenantId, userId, actor: "user" };
  });
  beforeEach(async () => {
    await db.quote.deleteMany({ where: { tenantId } });
    await db.lead.deleteMany({ where: { tenantId } });
    await db.company.deleteMany({ where: { tenantId } });
    companyId = (await db.company.create({ data: { tenantId, name: "Minta Kft." } })).id;
  });
  afterAll(async () => {
    if (!db) return;
    await db.quote.deleteMany({ where: { tenantId } });
    await db.lead.deleteMany({ where: { tenantId } });
    await db.company.deleteMany({ where: { tenantId } });
    await db.tenant.deleteMany({ where: { id: tenantId } }).catch(() => undefined);
    await db.$disconnect();
  });

  it.each([["contacting", "working", "contacting"], ["qualified", "qualified", "qualified"], ["offer_sent", "offer", "offer_sent"], ["demo_done", "qualified", "demo_done"]])(
    "from %s: the stage on screen stays, and it comes back there on the date with one call to make", async (stage, shown, back) => {
      const id = await at(stage), until = inDays(30);
      const demoDoneAt = (await lead(id)).demoDoneAt;
      expect(await pause.pauseLead(id, { until, reason: "budget_cycle", note: "New budget in January" }, ctx)).toEqual({ success: true });
      expect(await lead(id)).toMatchObject({ status: "recall", outcome: "open", recallDate: until, recallReason: "budget_cycle", nextDue: until });
      expect(await kind(id)).toBe(shown);
      expect((await openTasks(id)).every((t) => t.dueDate! >= until)).toBe(true);
      expect(await db.leadStatusHistory.findFirst({ where: { leadId: id }, orderBy: { id: "desc" } })).toMatchObject({ event: "paused", note: "New budget in January", actorUserId: userId });

      await sweep(tenantId, inDays(29));
      expect((await lead(id)).status).toBe("recall");
      const day = inDays(31);
      expect(await sweep(tenantId, day)).toMatchObject({ recallWoken: 1, errors: 0 });
      expect(await lead(id)).toMatchObject({ status: back, outcome: "open", nextDue: day, demoDoneAt });
      expect(await kind(id)).toBe(shown);
      expect(await openTasks(id)).toEqual([expect.objectContaining({ type: "call", dueDate: day })]);
    });

  it("a demo without a job of its own comes back as qualified: the visit is off", async () => {
    const id = await at("demo_booked");
    expect(await pause.pauseLead(id, { until: inDays(10), reason: "timing" }, ctx)).toEqual({ success: true });
    await sweep(tenantId, inDays(11));
    expect((await lead(id)).status).toBe("qualified");
  });

  it("a demo day that is still ahead stays agreed; with a price out it goes on at the offer", async () => {
    const ahead = await at("demo_booked");
    await db.task.create({ data: { tenantId, leadId: ahead, title: "Demó: Minta", type: "meeting", status: "created", startsAt: inDays(20), dueDate: inDays(20) } });
    expect(await pause.pauseLead(ahead, { until: inDays(10), reason: "timing" }, ctx)).toEqual({ success: true });
    await sweep(tenantId, inDays(11));
    expect((await lead(ahead)).status).toBe("demo_booked");

    const priced = await at("demo_booked");
    await db.quote.create({ data: { tenantId, leadId: priced, companyId, title: "Slab", quoteNumber: `P-${priced}`, status: "sent", sentAt: new Date(), template: "big_service", netAmount: 100, vatAmount: 27, grossAmount: 127 } });
    await pause.pauseLead(priced, { until: inDays(10), reason: "timing" }, ctx);
    await sweep(tenantId, inDays(11));
    expect((await lead(priced)).status).toBe("offer_sent");

    // Lost and opened again since: that offer was of the round before.
    const second = await at("demo_booked");
    await db.quote.create({ data: { tenantId, leadId: second, companyId, title: "Slab", quoteNumber: `P-${second}`, status: "sent", sentAt: inDays(-9), createdAt: inDays(-9), template: "big_service", netAmount: 100, vatAmount: 27, grossAmount: 127 } });
    await db.leadStatusHistory.create({ data: { tenantId, leadId: second, fromStatus: "offer_sent", toStatus: "lost", event: "lead_lost", at: inDays(-5) } });
    await pause.pauseLead(second, { until: inDays(10), reason: "timing" }, ctx);
    await sweep(tenantId, inDays(11));
    expect((await lead(second)).status).toBe("qualified");
  });

  it("an offer that was refused during the pause is not out any more: it goes on where a new one is made", async () => {
    const id = await at("offer_sent");
    await pause.pauseLead(id, { until: inDays(10), reason: "timing" }, ctx);
    await db.quote.updateMany({ where: { tenantId, leadId: id }, data: { status: "rejected" } });
    await sweep(tenantId, inDays(11));
    expect((await lead(id)).status).toBe("qualified");
  });

  it("in winter it is back that same morning: the round runs at 8, the date says 9, and an agreed hour stays", async () => {
    const id = await at("qualified"), until = new Date(Date.UTC(2027, 0, 11, 13)); // 14:00 in Budapest
    await pause.pauseLead(id, { until, reason: "timing" }, ctx);
    await sweep(tenantId, new Date(Date.UTC(2027, 0, 10, 7)));
    expect((await lead(id)).status).toBe("recall");
    await sweep(tenantId, new Date(Date.UTC(2027, 0, 11, 7)));
    expect(await lead(id)).toMatchObject({ status: "qualified", nextDue: until });
    expect((await openTasks(id)).map((t) => t.dueDate)).toEqual([until]);
  });

  it("coming back is not a new step: no automation of the stage runs a second time", async () => {
    const { runAutomations } = await import("@/lib/automations/engine");
    const id = await at("qualified");
    await pause.pauseLead(id, { until: inDays(30), reason: "timing" }, ctx);
    vi.mocked(runAutomations).mockClear();
    await pause.resumeLead(id, ctx);
    await pause.pauseLead(id, { until: inDays(30), reason: "timing" }, ctx);
    await db.lead.update({ where: { id }, data: { recallDate: inDays(-0.1), nextDue: inDays(-0.1) } });
    await db.task.updateMany({ where: { leadId: id, status: "created" }, data: { dueDate: inDays(-0.1) } });
    await service.logLeadCallOutcome(id, { outcome: "no_answer", note: "Nem vette fel" }, ctx);
    expect((await lead(id)).status).toBe("qualified");
    expect(vi.mocked(runAutomations).mock.calls.map(([e]) => (e as { toStatus?: string }).toStatus)).toEqual(["recall"]);
  });

  it("resumed by hand before the date it is back at its stage, due today, with one call", async () => {
    const id = await at("qualified");
    await pause.pauseLead(id, { until: inDays(30), reason: "timing" }, ctx);
    expect(await pause.resumeLead(id, ctx)).toEqual({ success: true });
    const l = await lead(id);
    expect(l.status).toBe("qualified");
    expect(l.nextDue!.getTime()).toBeLessThan(Date.now() + 1000);
    expect(await openTasks(id)).toHaveLength(1);
    expect(await pause.resumeLead(id, ctx)).toEqual({ error: "It is not paused" });
  });

  it("paused again only moves the date and the reason, and the stage is still known after it", async () => {
    const id = await at("qualified"), later = inDays(60);
    await pause.pauseLead(id, { until: inDays(30), reason: "timing" }, ctx);
    expect(await pause.pauseLead(id, { until: later, reason: "no_decision" }, ctx)).toEqual({ success: true });
    expect(await lead(id)).toMatchObject({ status: "recall", recallDate: later, recallReason: "no_decision", nextDue: later });
    expect((await openTasks(id)).map((t) => t.dueDate)).toEqual([later]);
    await sweep(tenantId, inDays(61));
    expect((await lead(id)).status).toBe("qualified");
  });

  it("a call agreed for before the date is off with the pause, one after it stands", async () => {
    const id = await at("qualified");
    const task = (title: string, dueDate: Date) => db.task.create({ data: { tenantId, leadId: id, companyId, title, type: "call", status: "created", dueDate } });
    const before = await task("Visszahívás: Minta", inDays(2)), after = await task("Visszahívás: Minta", inDays(40));
    await pause.pauseLead(id, { until: inDays(30), reason: "timing" }, ctx);
    expect((await db.task.findUniqueOrThrow({ where: { id: before.id } })).status).toBe("cancelled");
    expect((await db.task.findUniqueOrThrow({ where: { id: after.id } })).status).toBe("created");
  });

  it("needs a day ahead and a reason, no visit before that day, and an open opportunity", async () => {
    const id = await at("qualified");
    expect(await pause.pauseLead(id, { until: inDays(-1), reason: "timing" }, ctx)).toEqual({ error: "Choose a day ahead" });
    expect(await pause.pauseLead(id, { until: inDays(5), reason: "x" as never }, ctx)).toEqual({ error: "Say why it waits" });
    await db.task.create({ data: { tenantId, leadId: id, title: "Demó: Minta", type: "meeting", status: "created", startsAt: inDays(2), dueDate: inDays(2), bookingKind: "job" } });
    expect(await pause.pauseLead(id, { until: inDays(5), reason: "timing" }, ctx)).toHaveProperty("error", expect.stringContaining("visit"));
    const lost = await at("contacting");
    await service.setLeadOutcome(lost, "lost", ctx, "no_need");
    expect(await pause.pauseLead(lost, { until: inDays(5), reason: "timing" }, ctx)).toEqual({ error: "Only an open opportunity can be paused" });
    expect(await pause.pauseLead(id, { until: inDays(5), reason: "timing" }, { ...ctx, tenantId: tenantId + 100000 })).toHaveProperty("error");
  });

  it("nobody answers on the day it comes back: the chase starts, and a qualified one stays qualified", async () => {
    const id = await at("qualified");
    await pause.pauseLead(id, { until: inDays(30), reason: "timing" }, ctx);
    await db.lead.update({ where: { id }, data: { recallDate: inDays(-0.1), nextDue: inDays(-0.1) } });
    await db.task.updateMany({ where: { leadId: id, status: "created" }, data: { dueDate: inDays(-0.1) } });
    expect(await service.logLeadCallOutcome(id, { outcome: "no_answer", note: "Nem vette fel" }, ctx)).toMatchObject({ success: true });
    expect(await lead(id)).toMatchObject({ status: "qualified", attempts: 1 });
    expect((await lead(id)).nextDue!.getTime()).toBeGreaterThan(Date.now());
    // The mail after a missed call and the next try, not once more the tasks of a stage it entered long ago.
    expect((await openTasks(id)).map((t) => t.type).sort()).toEqual(["call", "email"]);
  });
});
