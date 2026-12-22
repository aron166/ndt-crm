import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Prisma } from "@prisma/client";
import { runIdleAutomations } from "./idle";
import { db } from "@/lib/db";

vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

vi.mock("@/lib/db", () => ({
  db: {
    automationRule: { findMany: vi.fn(), update: vi.fn() },
    deal: { findMany: vi.fn() },
    lead: { findMany: vi.fn() },
    task: { create: vi.fn(), findMany: vi.fn() },
    interaction: { groupBy: vi.fn(), findMany: vi.fn(async () => []) },
    auditLog: { findMany: vi.fn(async () => []) },
    automationFiring: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const mockDb = db as unknown as {
  automationRule: { findMany: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  deal: { findMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

function idleRule(over: Record<string, unknown> = {}) {
  return {
    id: 1, tenantId: 1, triggerType: "deal_idle_in_stage", isActive: true,
    triggerConfig: { idleDays: 7 }, conditions: null,
    actionType: "create_task", actionConfig: { titleTemplate: "Tétlen deal: {company}" },
    ...over,
  };
}

function idleDeal(over: Record<string, unknown> = {}) {
  return {
    id: 5, companyId: 1, personId: 2, value: null, stageId: 3,
    stageEnteredAt: new Date("2026-01-01T00:00:00.000Z"),
    company: { name: "Acme Kft." },
    ...over,
  };
}

describe("runIdleAutomations", () => {
  let firingCreate: ReturnType<typeof vi.fn>;
  let taskCreate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    firingCreate = vi.fn().mockResolvedValue({});
    taskCreate = vi.fn().mockResolvedValue({});
    mockDb.automationRule.update.mockResolvedValue({});
    // Default: run the transaction callback against in-memory mocks.
    mockDb.$transaction.mockImplementation(
      async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({ automationFiring: { create: firingCreate }, task: { create: taskCreate } }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a task + firing for an idle deal", async () => {
    mockDb.automationRule.findMany.mockResolvedValue([idleRule()]);
    mockDb.deal.findMany.mockResolvedValue([idleDeal()]);

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));

    expect(res).toEqual({ rulesEvaluated: 1, tasksCreated: 1 });
    expect(firingCreate).toHaveBeenCalledOnce();
    expect(taskCreate).toHaveBeenCalledOnce();
    expect(mockDb.automationRule.update).toHaveBeenCalledWith({
      where: { id: 1 }, data: { lastRunAt: expect.any(Date) },
    });
  });

  it("does not stamp lastRunAt when the rule matched nothing", async () => {
    // lastRunAt means "this rule DID something". A cron rule that never fires
    // used to refresh its timestamp on every pass, which reads as working.
    mockDb.automationRule.findMany.mockResolvedValue([idleRule()]);
    mockDb.deal.findMany.mockResolvedValue([]);

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));

    expect(res).toEqual({ rulesEvaluated: 1, tasksCreated: 0 });
    expect(mockDb.automationRule.update).not.toHaveBeenCalled();
  });

  it("does not stamp lastRunAt when every matching deal is deduped away", async () => {
    // The deal matched, but the firing already existed (P2002), so nothing
    // actually happened. Matching a row is not the same as doing something.
    mockDb.automationRule.findMany.mockResolvedValue([idleRule()]);
    mockDb.deal.findMany.mockResolvedValue([idleDeal()]);
    mockDb.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "7" }),
    );

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));

    expect(res).toEqual({ rulesEvaluated: 1, tasksCreated: 0 });
    expect(mockDb.automationRule.update).not.toHaveBeenCalled();
  });

  it("does not stamp lastRunAt when the rule matched nothing", async () => {
    // lastRunAt means "this rule DID something". A cron rule that never fires
    // used to refresh its timestamp on every pass, which reads as working.
    mockDb.automationRule.findMany.mockResolvedValue([idleRule()]);
    mockDb.deal.findMany.mockResolvedValue([]);

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));

    expect(res).toEqual({ rulesEvaluated: 1, tasksCreated: 0 });
    expect(mockDb.automationRule.update).not.toHaveBeenCalled();
  });

  it("does not stamp lastRunAt when every matching deal is deduped away", async () => {
    // The deal matched, but the firing already existed (P2002), so nothing
    // actually happened. Matching a row is not the same as doing something.
    mockDb.automationRule.findMany.mockResolvedValue([idleRule()]);
    mockDb.deal.findMany.mockResolvedValue([idleDeal()]);
    mockDb.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "7" }),
    );

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));

    expect(res).toEqual({ rulesEvaluated: 1, tasksCreated: 0 });
    expect(mockDb.automationRule.update).not.toHaveBeenCalled();
  });

  it("scopes the deal query by stage + idle cutoff", async () => {
    mockDb.automationRule.findMany.mockResolvedValue([idleRule({ triggerConfig: { idleDays: 10, stageId: 4 } })]);
    mockDb.deal.findMany.mockResolvedValue([]);

    await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));

    const where = mockDb.deal.findMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe(1);
    expect(where.stageId).toBe(4);
    expect(where.stageEnteredAt.lte).toEqual(new Date("2026-05-28T00:00:00.000Z")); // 10 days before
  });

  it("treats a duplicate firing (P2002) as already-fired and skips", async () => {
    mockDb.automationRule.findMany.mockResolvedValue([idleRule()]);
    mockDb.deal.findMany.mockResolvedValue([idleDeal()]);
    mockDb.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }),
    );

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));
    expect(res.tasksCreated).toBe(0);
  });

  it("skips deals that fail the rule's conditions", async () => {
    mockDb.automationRule.findMany.mockResolvedValue([
      idleRule({ conditions: [{ field: "value", op: "gt", value: 1_000_000 }] }),
    ]);
    mockDb.deal.findMany.mockResolvedValue([idleDeal({ value: null })]); // null < threshold → fails

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));
    expect(res.tasksCreated).toBe(0);
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });

  it("skips rules with a non-positive idleDays without querying deals", async () => {
    mockDb.automationRule.findMany.mockResolvedValue([idleRule({ triggerConfig: { idleDays: 0 } })]);

    const res = await runIdleAutomations(new Date("2026-06-07T00:00:00.000Z"));
    expect(res.tasksCreated).toBe(0);
    expect(mockDb.deal.findMany).not.toHaveBeenCalled();
  });
});

describe("lead_idle", () => {
  const m = db as unknown as {
    automationRule: { findMany: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    lead: { findMany: ReturnType<typeof vi.fn> };
    automationFiring: { create: ReturnType<typeof vi.fn> };
    task: { create: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    interaction: { groupBy: ReturnType<typeof vi.fn> };
  };
  const now = new Date("2026-09-10T07:00:00.000Z");
  const rule = { id: 3, tenantId: 1, triggerType: "lead_idle", isActive: true, triggerConfig: { idleDays: 3 }, conditions: null, actionType: "create_task", actionConfig: { titleTemplate: "Kövesd: {company}" } };
  const lead = { id: 42, status: "call_1", outcome: "open", channel: null, source: null, serviceInterest: null, companyId: 10, createdAt: new Date("2026-09-01T00:00:00Z"), estimatedValue: null, company: { name: "Acme" }, contact: { personId: 20 }, statusHistory: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    m.automationRule.findMany.mockResolvedValue([rule]);
    m.automationRule.update.mockResolvedValue({});
    m.lead.findMany.mockResolvedValue([lead]);
    m.task.findMany.mockResolvedValue([]);
    m.automationFiring.create.mockResolvedValue({});
    m.task.create.mockResolvedValue({ id: 1 });
  });

  it("fires for a lead whose last contact is older than idleDays (claim first, then task)", async () => {
    m.interaction.groupBy.mockResolvedValue([]); // never contacted → createdAt counts
    const res = await runIdleAutomations(now);
    expect(res.tasksCreated).toBe(1);
    expect(m.automationFiring.create).toHaveBeenCalledWith({ data: { tenantId: 1, ruleId: 3, leadId: 42, stageEnteredAt: lead.createdAt } });
    expect(m.task.create.mock.calls[0][0].data).toMatchObject({ leadId: 42, title: "Kövesd: Acme" });
    expect(m.automationRule.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { lastRunAt: now } });
  });

  it("leaves out a reply that still waits for a check", async () => {
    m.interaction.groupBy.mockResolvedValue([]);
    const waiting = { ...lead, id: 43, status: "new", assignedToId: null, customFields: { explee: { intent: "email_changed" } } };
    m.lead.findMany.mockImplementation(async ({ where }: { where: { sourceApp?: string; id?: { notIn: number[] } } }) =>
      where.sourceApp === "explee" ? [waiting] : [lead, waiting].filter((l) => !where.id?.notIn.includes(l.id)));
    expect((await runIdleAutomations(now)).tasksCreated).toBe(1);
    expect(m.task.create.mock.calls.map((c) => c[0].data.leadId)).toEqual([42]);
  });

  it("does not stamp lastRunAt when no lead matched at all", async () => {
    m.lead.findMany.mockResolvedValue([]);
    const res = await runIdleAutomations(now);
    expect(res.tasksCreated).toBe(0);
    expect(m.automationRule.update).not.toHaveBeenCalled();
  });

  it("skips a lead contacted recently", async () => {
    m.interaction.groupBy.mockImplementation(async (args: { by: string[] }) =>
      args.by[0] === "leadId" ? [{ leadId: 42, _max: { occurredAt: new Date("2026-09-09T12:00:00Z") } }] : []);
    const res = await runIdleAutomations(now);
    expect(res.tasksCreated).toBe(0);
    expect(m.automationFiring.create).not.toHaveBeenCalled();
    // Matched the query, rejected by the idle cutoff: nothing happened, so the
    // rule must not claim it ran. This is the site that used to stamp anyway.
    expect(m.automationRule.update).not.toHaveBeenCalled();
  });

  it("a duplicate firing claim (P2002) skips without creating a task", async () => {
    m.interaction.groupBy.mockResolvedValue([]);
    m.automationFiring.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    const res = await runIdleAutomations(now);
    expect(res.tasksCreated).toBe(0);
    expect(m.task.create).not.toHaveBeenCalled();
    expect(m.automationRule.update).not.toHaveBeenCalled();
  });
});
