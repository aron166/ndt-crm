// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A new lead ends with one open first call, also with the seeded "new lead" rule on. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const SLUG = "it-one-call";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));

describe.skipIf(!enabled)("a new lead has one first call (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let startLeadLifecycle: (typeof import("@/lib/leads/lifecycle-sweep"))["startLeadLifecycle"];
  let runAutomations: (typeof import("@/lib/automations/engine"))["runAutomations"];
  let tenant: number, userId: number;
  const own = { tenant: { slug: SLUG } };
  async function clean() {
    await db.automationRule.deleteMany({ where: own });
    await db.task.deleteMany({ where: own });
    await db.leadStatusHistory.deleteMany({ where: { lead: own } });
    await db.lead.deleteMany({ where: own });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ startLeadLifecycle } = await import("@/lib/leads/lifecycle-sweep"));
    ({ runAutomations } = await import("@/lib/automations/engine"));
    tenant = (await db.tenant.upsert({ where: { slug: SLUG }, update: {}, create: { name: "IT Egy hívás", slug: SLUG } })).id;
    userId = (await db.user.upsert({ where: { email: "it-one-call@example.test" }, update: {}, create: { tenantId: tenant, name: "Teszt", email: "it-one-call@example.test", passwordHash: "x" } })).id;
  });
  beforeEach(clean);
  afterAll(async () => { await clean(); await db.user.deleteMany({ where: { id: userId } }); await db.tenant.deleteMany({ where: { slug: SLUG } }); await db.$disconnect(); });

  /** The seeded rule, as the migration writes it. */
  const SEEDED = { titleTemplate: "Lead megkeresése: {company}", type: "call", category: "revenue_generating", dueInDays: 1, descriptionTemplate: "Új lead a(z) {sourceApp} csatornán. {message}" };
  async function arrives(rule: object, started = true) {
    await db.automationRule.create({ data: { tenantId: tenant, name: "Új lead", triggerType: "lead_created", actionType: "create_task", actionConfig: rule } });
    const { id } = await db.lead.create({ data: { tenantId: tenant, status: "new", assignedToId: userId } });
    if (started) await startLeadLifecycle(tenant, id);
    await runAutomations({ type: "lead_created", tenantId: tenant, leadId: id, companyId: null, personId: null, companyName: "Minta Kft.", fields: { sourceApp: "web", message: null } });
    return (await db.task.findMany({ where: { leadId: id, status: "created" }, orderBy: { id: "asc" } })).map((t) => t.title.split(":")[0]);
  }

  it("the seeded rule adds no second one", async () => {
    expect(await arrives(SEEDED)).toEqual(["Első hívás (SLA)"]);
  });
  it("it still makes the call when the lead got none, so nobody is left without one", async () => {
    expect(await arrives(SEEDED, false)).toEqual(["Lead megkeresése"]);
  });
  it.each([
    ["a later call", { ...SEEDED, dueInDays: 5 }],
    ["another kind of task", { ...SEEDED, type: "email" }],
  ])("%s that a rule asks for is made", async (_n, rule) => {
    expect(await arrives(rule)).toEqual(["Első hívás (SLA)", "Lead megkeresése"]);
  });
  it("so is a call for a named colleague", async () => {
    expect(await arrives({ ...SEEDED, assignedToId: userId })).toHaveLength(2);
  });
});
