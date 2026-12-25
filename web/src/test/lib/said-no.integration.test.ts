// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Somebody says no, on a real database: nobody calls them while the question waits, a call agreed since answers it, and an
 * app key can only ask. Skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Nemleges";
const MAIL = "it-nemleges@pelda.example.test";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));
vi.mock("@/lib/app-key-auth", async (orig) => ({ ...(await orig<object>()), validateAppKey: async () => ({ keyId: 1, tenantId: 1, appSlug: "corvid" }) }));

describe.skipIf(!enabled)("somebody says no (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let prop: typeof import("@/lib/leads/proposals") & typeof import("@/lib/leads/decide-proposal");
  let ingest: typeof import("@/lib/leads/ingest");
  let schema: typeof import("@/lib/leads/schema");
  let queue: typeof import("@/app/(app)/leads/queue/queue-data");
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let getDriveQueue: (typeof import("@/lib/leads/drive"))["getDriveQueue"];
  let userId: number;
  /** Another suite counts tenant 1's leads without a date: what makes such leads runs in a tenant of its own. */
  let own: number;
  const yesterday = new Date(Date.now() - 86_400_000);

  const NO = "Köszönjük, nem kérjük.";
  /** Their mail said no: the question it left on the lead. `mail` = which mail. */
  const saysNo = (leadId: number, mail = "nem", note = NO) => prop.proposeLost({ tenantId: 1, leadId, reason: "no_need", by: "explee", signalId: mail, note });

  /** A lead somebody already works on, with a call that is late. */
  const worked = async (over: object = {}) => {
    const c = await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.` } });
    const p = await db.person.create({ data: { tenantId: 1, firstName: "Elek", lastName: MARK, email: MAIL } });
    const contact = await db.contact.create({ data: { tenantId: 1, companyId: c.id, personId: p.id, email: MAIL, phone: "+36 1 000 0000" } });
    const l = await db.lead.create({
      data: {
        tenantId: 1, companyId: c.id, contactId: contact.id, assignedToId: userId, subject: MARK, status: "contacting", source: "corvid", sourceApp: "corvid", channel: "cold_email",
        nextAction: "Hívás", nextDue: yesterday, receivedDate: yesterday, createdAt: yesterday, ...over,
      },
    });
    await db.task.create({ data: { tenantId: 1, leadId: l.id, companyId: c.id, assignedToId: userId, title: `${MARK} hívás`, type: "call", status: "created", dueDate: yesterday } });
    return l.id;
  };
  const wipe = async () => {
    const ours = { company: { name: { startsWith: MARK } } };
    await db.task.deleteMany({ where: { OR: [ours, { lead: ours }] } });
    await db.interaction.deleteMany({ where: { OR: [ours, { lead: ours }, { person: { email: MAIL } }] } });
    await db.lead.deleteMany({ where: ours });
    await db.contact.deleteMany({ where: ours });
    await db.appEvent.deleteMany({ where: ours });
    await db.person.deleteMany({ where: { email: MAIL } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.campaign.deleteMany({ where: { slug: "it-nemleges" } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    prop = { ...(await import("@/lib/leads/proposals")), ...(await import("@/lib/leads/decide-proposal")) };
    ingest = await import("@/lib/leads/ingest");
    schema = await import("@/lib/leads/schema");
    queue = await import("@/app/(app)/leads/queue/queue-data");
    ({ getToday } = await import("@/app/(app)/_today/queries"));
    ({ getDriveQueue } = await import("@/lib/leads/drive"));
    await db.tenant.upsert({ where: { id: 1 }, update: {}, create: { id: 1, name: "Test", slug: "it-no" } });
    own = (await db.tenant.upsert({ where: { slug: "it-no-own" }, update: {}, create: { name: MARK, slug: "it-no-own" } })).id;
    userId = (await db.user.upsert({ where: { email: "it-no@example.test" }, update: {}, create: { tenantId: 1, name: "Teszt", email: "it-no@example.test", passwordHash: "x" } })).id;
  });
  beforeEach(async () => { await wipe(); });
  afterAll(async () => { await wipe(); await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect(); });

  it("a no on a lead being worked: it stays open, but is on no call list, and the question stands on Ma", async () => {
    const id = await worked();
    await saysNo(id);
    expect(await db.lead.findUnique({ where: { id } })).toMatchObject({ status: "contacting", outcome: "open" });
    const today = await getToday(userId, new Date());
    expect(today.leads.map((l) => l.id)).not.toContain(id);
    expect(today.callbacks.map((c) => c.leadId)).not.toContain(id);
    expect((await queue.getQueueRows(userId, 1, 100, true)).map((r) => r.id)).not.toContain(id);
    expect((await getDriveQueue(1)).map((l) => l.id)).not.toContain(id);
    expect(today.checks).toMatchObject([{ id, text: NO, proposalId: expect.any(Number) }]);
  });

  it("a call nobody answered does not answer the question; a later agreed call does, also when an app logs it", async () => {
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const id = await worked({ status: "new" });
    await saysNo(id);
    expect(await logLeadCallOutcome(id, { outcome: "no_answer", note: "Nem vette fel" }, { tenantId: 1, userId, actor: "user" })).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    const at = new Date(Date.now() + 2 * 86_400_000).toISOString();
    expect(await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Hívjuk csütörtökön", callbackAt: at }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "cockpit" })).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).toBeNull();
  });

  it("a call from before the no, logged after it, does not answer the question", async () => {
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const id = await worked();
    await saysNo(id);
    const callbackAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    expect(await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Tegnapi hívás", callbackAt, occurredAt: yesterday }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "calls" })).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    expect((await getToday(userId, new Date())).leads.map((l) => l.id)).not.toContain(id);
  });

  it("a question after a no waits for a check: somebody sees it, nobody is told to call", async () => {
    const id = await worked({ status: "new", nextDue: null, source: "explee", sourceApp: "explee", customFields: { explee: { intent: "question", saidNo: true } } });
    await db.interaction.create({ data: { tenantId: 1, leadId: id, type: "email", direction: "inbound", notes: "Re: Ajánlat\n\nÉs mennyibe kerül?" } });
    const today = await getToday(userId, new Date());
    expect(today.checks).toMatchObject([{ id, text: "És mennyibe kerül?", proposalId: null }]);
    expect(today.leads.map((l) => l.id)).not.toContain(id);
  });

  it("a no a person already answered is not asked again when it is sent twice, a new one is", async () => {
    const id = await worked();
    await saysNo(id);
    const q = (await prop.pendingProposal(1, id))!;
    await prop.decideProposal(q.id, false, { tenantId: 1, userId, actor: "user" });
    await saysNo(id);
    expect(await prop.pendingProposal(1, id)).toBeNull();
    await saysNo(id, "nem2", "Mondtam, hogy nem.");
    expect(await prop.pendingProposal(1, id)).toMatchObject({ note: "Mondtam, hogy nem." });
  });

  it("a colleague's good campaign reply does not answer another person's no", async () => {
    const { startHeldReply } = await import("@/lib/leads/lifecycle-sweep");
    const id = await worked({ status: "new", nextDue: null, sourceApp: "explee", customFields: { explee: { intent: "question" } } });
    await prop.proposeLost({ tenantId: 1, leadId: id, reason: "no_need", by: "explee", signalId: "m1" });
    expect(await startHeldReply(1, id, { userId, keepNo: true })).toBeNull();
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
  });

  it("a lead that said no: its e-mail to write is off Ma too, and every question can be reached there", async () => {
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) {
      const id = await worked(i === 0 ? { status: "recall", recallDate: new Date(Date.now() + 30 * 86_400_000) } : {});
      await db.task.create({ data: { tenantId: 1, leadId: id, assignedToId: userId, title: `${MARK} levél`, type: "email", status: "created", dueDate: yesterday } });
      await prop.proposeLost({ tenantId: 1, leadId: id, reason: "no_need", by: "explee", signalId: "m1" });
      ids.push(id);
    }
    const all = await getToday(userId, new Date(), true);
    expect(all.tasks.filter((t) => t.title === `${MARK} levél`)).toEqual([]);
    expect(all.checks.map((c) => c.id)).toEqual(expect.arrayContaining(ids));
    expect([all.moreChecks, (await getToday(userId, new Date())).checks.length]).toEqual([0, 5]);
  });

  it("a lead closed another way and reopened does not ask the old question", async () => {
    const { setLeadOutcome } = await import("@/lib/leads/service");
    const id = await worked();
    await saysNo(id);
    const ctx = { tenantId: 1, userId, actor: "user" as const };
    expect(await setLeadOutcome(id, "lost", ctx, "price")).toHaveProperty("success");
    expect(await setLeadOutcome(id, "open", ctx, "They wrote again")).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).toBeNull();
  });

  it("answering one question does not answer a newer one the person never saw", async () => {
    const id = await worked();
    const ask = (signalId: string) => prop.proposeLost({ tenantId: 1, leadId: id, reason: "no_need", by: "explee", signalId });
    await ask("m1");
    const seen = (await prop.pendingProposal(1, id))!;
    await ask("m2");
    expect(await prop.decideProposal(seen.id, false, { tenantId: 1, userId, actor: "user" })).toEqual({ success: true });
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
  });

  it("an app key logs a no: the call is saved, the lead stays open and a person is asked", async () => {
    const id = await worked();
    const { POST } = await import("@/app/api/leads/[id]/interactions/route");
    const res = await POST(new Request("http://x/", { method: "POST", body: JSON.stringify({ outcome: "not_interested", note: "Nem kéri", lost_reason: "no_need" }) }), { params: Promise.resolve({ id: String(id) }) });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ interactionId: expect.any(Number), outcome: "open", proposed: "lost" });
    expect(await db.lead.findUnique({ where: { id } })).toMatchObject({ status: "contacting", outcome: "open" });
    expect(await prop.pendingProposal(1, id)).toMatchObject({ proposedBy: "corvid" });
  });

  it("an app key cannot close a lead by editing it either", async () => {
    const { PATCH } = await import("@/app/api/leads/[id]/route");
    for (const body of [{ outcome: "lost", lost_reason: "Túl messze vannak" }, { status: "lost", lost_code: "no_need" }]) {
      await wipe();
      const id = await worked();
      const res = await PATCH(new Request("http://x/", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: String(id) }) });
      expect([res.status, (await res.json()).proposed]).toEqual([200, "lost"]);
      expect(await db.lead.findUnique({ where: { id } })).toMatchObject({ outcome: "open" });
      expect(await prop.pendingProposal(1, id)).toMatchObject({ note: "lost_reason" in body ? "Túl messze vannak" : null });
    }
  });

  it("an ad tag is a campaign only when it is one of ours, and nobody's text reaches the log that cannot be erased", async () => {
    await db.campaign.create({ data: { tenantId: own, name: MARK, slug: "it-nemleges" } });
    const take = async (utm: string) => {
      const intake = schema.leadIntakeSchema.parse({ company_name: `${MARK} ${utm}`, contact_email: MAIL, source: "web_form", utm_campaign: utm });
      const r = await db.$transaction((tx) => ingest.ingestLead(intake, { tenantId: own, appSlug: "landing" }, tx));
      return db.lead.findUniqueOrThrow({ where: { id: r.leadId } });
    };
    expect((await take("it-nemleges")).campaign).toBe("it-nemleges");
    const odd = await take("titkos.tamas@pelda.hu");
    expect(odd.campaign).toBeNull();
    await db.lead.update({ where: { id: odd.id }, data: { campaign: "Titkos Tamás", source: "Titkos Tamás szólt", lostReason: "Titkos Tamás miatt" } });
    await db.lead.update({ where: { id: odd.id }, data: { campaign: "it-nemleges", source: "corvid", lostReason: "price" } });
    const log = await db.leadEvent.findMany({ where: { leadId: odd.id }, orderBy: { id: "asc" } });
    expect(JSON.stringify(log).toLowerCase()).not.toContain("titkos");
    expect(log.at(-1)!.changes).toEqual({ campaign: {}, source: {}, lost_reason: {} });
    await db.lead.update({ where: { id: odd.id }, data: { source: "telefon", campaign: null, lostReason: "no_need" } });
    expect((await db.leadEvent.findFirst({ where: { leadId: odd.id }, orderBy: { id: "desc" } }))!.changes).toEqual({
      campaign: { from: "it-nemleges", to: null }, source: { from: "corvid", to: "telefon" }, lost_reason: { from: "price", to: "no_need" },
    });
  });
});
