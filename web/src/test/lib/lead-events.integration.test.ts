// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The event log and the close proposals on a real database: the triggers catch writes the app forgot to announce,
 * nobody rewrites history, and a proposal is decided once, inside its tenant. Skipped unless CONTENT_IT_DATABASE_URL is local.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Esemény";
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));

describe.skipIf(!enabled)("lead events and proposals (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let stamp: typeof import("@/lib/leads/actor-stamp");
  let door: typeof import("@/lib/leads/open-lead");
  let prop: typeof import("@/lib/leads/proposals") & typeof import("@/lib/leads/decide-proposal");
  let userId: number; let companyId: number; let leadId: number;

  const events = (kind?: string) => db.leadEvent.findMany({ where: { leadId, ...(kind ? { kind } : {}) }, orderBy: { id: "asc" } });
  const wipe = async () => {
    await db.task.deleteMany({ where: { title: { startsWith: MARK } } });
    await db.task.deleteMany({ where: { lead: { subject: MARK } } });
    await db.interaction.deleteMany({ where: { company: { name: MARK } } });
    await db.quote.deleteMany({ where: { company: { name: MARK } } });
    await db.lead.deleteMany({ where: { subject: MARK } });
    await db.company.deleteMany({ where: { name: MARK } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    stamp = await import("@/lib/leads/actor-stamp");
    door = await import("@/lib/leads/open-lead");
    prop = { ...(await import("@/lib/leads/proposals")), ...(await import("@/lib/leads/decide-proposal")) };
    await db.campaign.upsert({ where: { tenantId_slug: { tenantId: 1, slug: "minta" } }, update: {}, create: { tenantId: 1, name: "Minta", slug: "minta" } });
    await db.tenant.upsert({ where: { id: 1 }, update: {}, create: { id: 1, name: "Test", slug: "it-events" } });
    userId = (await db.user.upsert({ where: { email: "it-events@example.test" }, update: {}, create: { tenantId: 1, name: "Teszt", email: "it-events@example.test", passwordHash: "x" } })).id;
  });
  beforeEach(async () => {
    await wipe();
    companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
    leadId = (await db.$transaction((tx) => door.openLead(tx, {
      tenantId: 1, companyId, subject: MARK, source: "corvid", sourceApp: "corvid", channel: "cold_email", campaign: "minta", status: "new", receivedDate: new Date(), nextDue: new Date(Date.now() + 30 * 86_400_000),
    }, { userId: null, agentId: "corvid" }))).id;
  });
  afterAll(async () => { await wipe(); await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect(); });

  it("a new lead is logged with where it came from and who brought it", async () => {
    expect(await events()).toMatchObject([{ kind: "created", actorAgentId: "corvid", actorUserId: null, changes: { source: "corvid", campaign: "minta" } }]);
  });

  it("a change by a person carries old value, new value and the person", async () => {
    await stamp.asActor({ userId }, (tx) => tx.lead.update({ where: { id: leadId }, data: { estimatedValue: 5000 } }));
    expect(await events("changed")).toMatchObject([{ actorUserId: userId, changes: { estimated_value: { from: null, to: 5000 } } }]);
  });

  it("a write that names nobody is still logged, and the actor of the last transaction does not leak into it", async () => {
    await stamp.asActor({ userId }, (tx) => tx.lead.update({ where: { id: leadId }, data: { attempts: 1 } }));
    await db.lead.update({ where: { id: leadId }, data: { attempts: 2 } });
    expect((await events("changed")).map((e) => e.actorUserId)).toEqual([userId, null]);
  });

  it("free and personal text is named, never copied; a bare sync stamp is no event", async () => {
    await db.lead.update({ where: { id: leadId }, data: { message: "Titkos Tamás kéri", customFields: { contact_name: "Titkos Tamás", explee: { syncedAt: "1" } } } });
    await db.lead.update({ where: { id: leadId }, data: { customFields: { contact_name: "Titkos Tamás", explee: { syncedAt: "2" } } } });
    const changed = await events("changed");
    expect(changed).toHaveLength(1);
    expect(changed[0].changes).toMatchObject({ message: {}, custom_fields: {} });
    expect(JSON.stringify(changed)).not.toContain("Titkos");
  });

  it("calls, offers and visits land in the same list, also a mail linked to the lead later", async () => {
    const mail = await db.interaction.create({ data: { tenantId: 1, companyId, type: "email", direction: "inbound" } });
    expect(await events("touch")).toHaveLength(0);
    await db.interaction.update({ where: { id: mail.id }, data: { leadId } });
    const q = await db.quote.create({ data: { tenantId: 1, companyId, leadId, quoteNumber: `IT-${leadId}`, title: MARK } });
    await db.quote.update({ where: { id: q.id }, data: { notes: "x" } });
    await db.quote.update({ where: { id: q.id }, data: { status: "sent" } });
    await db.task.create({ data: { tenantId: 1, leadId, title: MARK, type: "meeting", startsAt: new Date() } });
    await db.task.create({ data: { tenantId: 1, leadId, title: MARK, type: "call" } });
    expect((await events()).map((e) => e.kind)).toEqual(["created", "touch", "offer", "offer", "visit"]);
  });

  it("history cannot be rewritten, and outlives the lead", async () => {
    await expect(db.leadEvent.updateMany({ where: { leadId }, data: { kind: "stage" } })).rejects.toThrow(/append-only/);
    await expect(db.leadEvent.deleteMany({ where: { leadId } })).rejects.toThrow(/append-only/);
    await db.lead.delete({ where: { id: leadId } });
    expect((await events()).map((e) => e.kind)).toEqual(["created", "deleted"]);
  });

  const propose = (signalId = "m1") => prop.proposeLost({ tenantId: 1, leadId, reason: "no_need", by: "explee", signalId });
  const ctx = (tenantId = 1) => ({ tenantId, userId, actor: "user" as const });

  it("a proposal changes nothing until a person agrees; then the lead is lost with its reason", async () => {
    expect(await propose()).toBe(true);
    expect(await propose()).toBe(false);
    expect(await db.lead.findUnique({ where: { id: leadId } })).toMatchObject({ status: "new", outcome: "open" });
    const p = (await prop.pendingProposal(1, leadId))!;
    expect(await prop.decideProposal(p.id, true, ctx())).toEqual({ success: true });
    expect(await db.lead.findUnique({ where: { id: leadId } })).toMatchObject({ status: "lost", outcome: "lost", lostReason: "no_need" });
    expect(await events("stage")).toMatchObject([{ actorUserId: userId, changes: { event: "lead_lost" } }]);
  });

  it("kept open: the same mail never asks again, a new one does", async () => {
    await propose();
    const p = (await prop.pendingProposal(1, leadId))!;
    expect(await prop.decideProposal(p.id, false, ctx())).toEqual({ success: true });
    await propose();
    expect(await prop.pendingProposal(1, leadId)).toBeNull();
    await propose("m2");
    expect(await prop.pendingProposal(1, leadId)).not.toBeNull();
  });

  it("another tenant cannot answer, and two clicks decide once", async () => {
    await propose();
    const p = (await prop.pendingProposal(1, leadId))!;
    expect(await prop.decideProposal(p.id, true, ctx(2))).toHaveProperty("error");
    const both = await Promise.all([prop.decideProposal(p.id, true, ctx()), prop.decideProposal(p.id, false, ctx())]);
    expect(both.filter((r) => "success" in r)).toHaveLength(1);
  });
});
