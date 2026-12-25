// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Somebody says no, on a real database with a fake Explee: nobody calls them while the question waits, a later yes takes the
 * question back, an opt-out is suppressed at once, and an app key can only ask. Skipped unless CONTENT_IT_DATABASE_URL is
 * local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Nemleges";
const MAIL = "it-nemleges@pelda.example.test";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));
vi.mock("@/lib/tenant-settings", async (orig) => ({ ...(await orig<object>()), setTenantSettings: vi.fn() }));
vi.mock("@/lib/integrations/explee", async (orig) => ({ ...(await orig<object>()), getExpleeCreds: async () => ({ apiKey: "test", projectId: 71 }) }));
vi.mock("@/lib/app-key-auth", async (orig) => ({ ...(await orig<object>()), validateAppKey: async () => ({ keyId: 1, tenantId: 1, appSlug: "corvid" }) }));

type Msg = [id: string, intent: string | null, text: string, email?: string];

describe.skipIf(!enabled)("somebody says no (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let sync: typeof import("@/lib/leads/explee-sync");
  let prop: typeof import("@/lib/leads/proposals") & typeof import("@/lib/leads/decide-proposal");
  let ingest: typeof import("@/lib/leads/ingest");
  let schema: typeof import("@/lib/leads/schema");
  let queue: typeof import("@/app/(app)/leads/queue/queue-data");
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let getDriveQueue: (typeof import("@/lib/leads/drive"))["getDriveQueue"];
  let userId: number;
  /** Another suite counts tenant 1's leads without a date: what makes such leads runs in a tenant of its own. */
  let own: number;
  let tenant = 1;
  const yesterday = new Date(Date.now() - 86_400_000);
  let person = "";

  /** Explee as it answers when these replies are in the thread; the last one is the latest. */
  const explee = (replies: Msg[], o: { hot?: boolean; email?: string | null; minutesAgo?: number } = {}) => (async (input: URL | string) => {
    const p = new URL(String(input)).pathname.replace("/public/api/v1", "");
    const profile = { name: "Teszt Elek", email: o.email === undefined ? MAIL : o.email, company_name: `${MARK} Kft.` };
    const latest = replies.at(-1)![1];
    const body = p === "/autogtm/campaigns" ? { campaigns: [{ id: 5, name: "Kivitelezők december" }] }
      : p === "/autogtm/hot-leads" ? { leads: o.hot ? [{ ...profile, person_id: person, campaign_id: 5, why_hot: "Érdekli" }] : [] }
      : p.endsWith("/inbox") ? { contacts: String(input).includes("need_reply") ? [{ person_id: person, campaign_id: 5, latest_intent: latest, reply_count: 1, latest_reply_at: "2026-12-20T09:00:00Z" }] : [] }
      : {
        latest_intent: latest, lead: profile,
        messages: [
          { id: `${person}-ki`, type: "sent", subject: "Ajánlat", body_text: "Kimenő", ts: "2026-12-10T08:00:00Z" },
          ...replies.map(([id, intent, text], i) => ({ id: `${person}-${id}`, type: "reply", subject: "Re: Ajánlat", body_text: text, intent, ts: new Date(Date.now() - (o.minutesAgo ?? 60) * 60_000 + i * 60_000).toISOString() /* before any sync of this test */ })),
        ],
      };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  const run = async (...a: Parameters<typeof explee>) => {
    const r = await sync.syncExplee(tenant, explee(...a), true);
    expect(r).toMatchObject({ errors: 0 });
    return r;
  };
  const NO: Msg = ["nem", "not_interested", "Köszönjük, nem kérjük."];
  const STOP: Msg = ["stop", "unsubscribe", "Töröljenek a listáról."];
  const YES: Msg = ["igen", "hot_lead", "Mégis érdekel, hívjon."];

  const leads = () => db.lead.findMany({ where: { company: { name: { startsWith: MARK } } }, orderBy: { id: "asc" } });
  const companies = () => db.company.count({ where: { name: { startsWith: MARK } } });
  const suppressed = (email = MAIL) => db.suppression.count({ where: { tenantId: tenant, email } });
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
    await db.suppression.deleteMany({ where: { email: { contains: "nemleges" } } });
    await db.campaign.deleteMany({ where: { slug: "it-nemleges" } });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    sync = await import("@/lib/leads/explee-sync");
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
  beforeEach(async () => { tenant = 1; await wipe(); person = `p${Math.random().toString(36).slice(2)}`; });
  afterAll(async () => { await wipe(); await db.user.deleteMany({ where: { id: userId } }); await db.$disconnect(); });

  it("a no on a lead being worked: it stays open, but is on no call list, and the question stands on Ma", async () => {
    const id = await worked();
    await run([STOP]);
    expect(await db.lead.findUnique({ where: { id } })).toMatchObject({ status: "contacting", outcome: "open" });
    const today = await getToday(userId, new Date());
    expect(today.leads.map((l) => l.id)).not.toContain(id);
    expect(today.callbacks.map((c) => c.leadId)).not.toContain(id);
    expect((await queue.getQueueRows(userId, 1, 100, true)).map((r) => r.id)).not.toContain(id);
    expect((await getDriveQueue(1)).map((l) => l.id)).not.toContain(id);
    expect(today.checks).toMatchObject([{ id, text: "Töröljenek a listáról.", proposalId: expect.any(Number) }]);
    expect(await suppressed()).toBe(1);
  });

  it("a no, then a yes: the question is taken back and they are to be called again", async () => {
    const id = await worked();
    await run([NO]);
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    await run([NO, YES]);
    expect(await prop.pendingProposal(1, id)).toBeNull();
    expect((await getToday(userId, new Date())).leads.map((l) => l.id)).toContain(id);
  });

  it("a call nobody answered does not answer the question; a later agreed call does, also when an app logs it", async () => {
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const id = await worked({ status: "new" });
    await run([STOP]);
    expect(await logLeadCallOutcome(id, { outcome: "no_answer", note: "Nem vette fel" }, { tenantId: 1, userId, actor: "user" })).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    const at = new Date(Date.now() + 2 * 86_400_000).toISOString();
    expect(await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Hívjuk csütörtökön", callbackAt: at }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "cockpit" })).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).toBeNull();
  });

  it("a call from before the no, logged after it, does not answer the question", async () => {
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const id = await worked();
    await run([NO]);
    const callbackAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    expect(await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Tegnapi hívás", callbackAt, occurredAt: yesterday }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "calls" })).toHaveProperty("success");
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    expect((await getToday(userId, new Date())).leads.map((l) => l.id)).not.toContain(id);
  });

  it("a question after a cold no waits for a check: somebody sees it, nobody is told to call", async () => {
    await run([NO]);
    await run([NO, ["ar", "question", "És mennyibe kerül?"]]);
    const [lead] = await leads();
    const today = await getToday(userId, new Date());
    expect(today.checks).toMatchObject([{ id: lead.id, text: "És mennyibe kerül?", proposalId: null }]);
    expect(today.leads.map((l) => l.id)).not.toContain(lead.id);
  });

  it("a no holds every open lead of the person, however the address was typed; a yes frees them all and one is called", async () => {
    const a = await worked(), b = await worked({ nextDue: null });
    await db.contact.updateMany({ where: { leads: { some: { id: b } } }, data: { email: `Teszt Elek <${MAIL.toUpperCase().replace("@", "+ajanlat@")}>; masik@pelda.example.test` } });
    await db.task.deleteMany({ where: { leadId: b } });
    await run([NO]);
    expect(await Promise.all([a, b].map(async (id) => (await prop.pendingProposal(1, id))?.note))).toEqual([NO[2], NO[2]]);
    await run([NO, YES]);
    expect(await Promise.all([a, b].map((id) => prop.pendingProposal(1, id)))).toEqual([null, null]);
    expect(await db.task.count({ where: { leadId: { in: [a, b] }, type: "call", status: "created" } })).toBe(1);
  });

  it("two campaigns: what they wrote last counts, whichever we read first", async () => {
    const id = await worked();
    await run([YES], { minutesAgo: 30 });
    person += "b";
    await run([NO], { minutesAgo: 120 }); // older than the yes
    expect(await prop.pendingProposal(1, id)).toBeNull();
    person += "c";
    await run([NO], { minutesAgo: 10 });
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    person += "d";
    await run([YES], { minutesAgo: 20 }); // older than that no
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
    person += "e";
    await run([YES], { minutesAgo: 5 });
    expect(await prop.pendingProposal(1, id)).toBeNull();
  });

  it("a no a person already answered is not asked again by a full sync, a new one is", async () => {
    const id = await worked();
    await run([NO]);
    const q = (await prop.pendingProposal(1, id))!;
    await prop.decideProposal(q.id, false, { tenantId: 1, userId, actor: "user" });
    await run([NO]);
    expect(await prop.pendingProposal(1, id)).toBeNull();
    await run([NO, ["nem2", "not_interested", "Mondtam, hogy nem."]]);
    expect(await prop.pendingProposal(1, id)).toMatchObject({ note: "Mondtam, hogy nem." });
  });

  it("somebody who said no to a cold mail and later asks for a quote is called; a new no after that asks", async () => {
    await run([NO], { minutesAgo: 3 * 1440 });
    const id = await worked({ source: "web_form", sourceApp: "landing", createdAt: new Date() }); // came in today
    await run([NO], { minutesAgo: 3 * 1440 });
    expect(await prop.pendingProposal(1, id)).toBeNull();
    person += "b"; // the same old no in a campaign we never read
    await run([NO], { minutesAgo: 2 * 1440 });
    expect(await prop.pendingProposal(1, id)).toBeNull();
    expect((await getToday(userId, new Date())).leads.map((l) => l.id)).toContain(id);
    person += "c";
    await run([NO], { minutesAgo: -1 });
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
  });

  it("a colleague's good campaign reply does not answer another person's no", async () => {
    const { startHeldReply } = await import("@/lib/leads/lifecycle-sweep");
    const id = await worked({ status: "new", nextDue: null, sourceApp: "explee", customFields: { explee: { intent: "question" } } });
    await prop.proposeLost({ tenantId: 1, leadId: id, reason: "no_need", by: "explee", signalId: "m1" });
    expect(await startHeldReply(1, id, { userId, keepNo: true })).toBeNull();
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
  });

  it("a person closes the lead while the yes is being read: the owner still gets the call", async () => {
    const { callOnHotReply, REPLY_LEAD } = await import("@/lib/leads/hot-reply");
    const id = await worked();
    const row = await db.lead.findUniqueOrThrow({ where: { id }, select: REPLY_LEAD });
    await db.lead.update({ where: { id }, data: { status: "lost", outcome: "lost", closedAt: new Date() } });
    await db.task.deleteMany({ where: { leadId: id } });
    await callOnHotReply(1, [row], [], id, "explee", { hotAt: Date.now() - 60_000, noAt: 0, words: YES[2], seenUntil: Infinity });
    expect(await db.task.count({ where: { leadId: id, type: "call", status: "created" } })).toBe(1);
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

  it("an opt-out in a thread without an address suppresses the one we have for them", async () => {
    await worked();
    await run([NO]);
    await run([NO, STOP], { email: null });
    expect(await suppressed()).toBe(1);
  });

  it("a customer who writes again that they are interested: the deal stands, the owner gets one call with their words", async () => {
    const id = await worked({ status: "won", outcome: "won" });
    await db.task.deleteMany({ where: { leadId: id } });
    await run([YES]);
    await run([YES]);
    expect(await db.lead.findUnique({ where: { id } })).toMatchObject({ outcome: "won", status: "won" });
    expect(await db.task.findMany({ where: { leadId: id } })).toMatchObject([{ type: "call", assignedToId: userId, description: YES[2] }]);
  });

  it("a yes written before a person closed the lead, but read only after: the owner is told; one they had seen is not news", async () => {
    const closed = { status: "lost", outcome: "lost", lostReason: "unreachable", closedAt: new Date(Date.now() - 30 * 60_000), statusEnteredAt: new Date(Date.now() - 30 * 60_000) };
    const calls = async (lastSync: Date) => {
      await wipe();
      person += "x";
      const id = await worked(closed);
      await db.task.deleteMany({ where: { leadId: id } });
      const before = (await db.tenant.findUniqueOrThrow({ where: { id: 1 } })).settings;
      await db.tenant.update({ where: { id: 1 }, data: { settings: { expleeLastSyncAt: lastSync.toISOString() } } });
      await run([YES]); // written an hour ago
      await db.tenant.update({ where: { id: 1 }, data: { settings: before ?? {} } });
      return db.task.count({ where: { leadId: id, type: "call" } });
    };
    expect(await calls(yesterday)).toBe(1);
    expect(await calls(new Date(Date.now() - 45 * 60_000))).toBe(0);
  });

  it("a lead a colleague or an app opened after the no is still asked about: they did not write to us", async () => {
    const id = await worked({ createdAt: new Date() }); // corvid
    await run([NO]);
    expect(await prop.pendingProposal(1, id)).not.toBeNull();
  });

  it("a lead closed another way and reopened does not ask the old question", async () => {
    const { setLeadOutcome } = await import("@/lib/leads/service");
    const id = await worked();
    await run([NO]);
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

  it("a cold no is kept without a lead, once, also when two syncs run together; a later yes makes the lead with the old mails", async () => {
    tenant = own;
    await Promise.all([run([NO]), run([NO])]);
    expect([(await leads()).length, await companies()]).toEqual([0, 1]);
    await run([NO]);
    expect(await companies()).toBe(1);
    await run([NO, YES]);
    const [lead, ...more] = await leads();
    expect([more.length, await companies()]).toEqual([0, 1]);
    expect(await db.interaction.count({ where: { leadId: lead.id, type: "email" } })).toBe(3);
  });

  it("mails kept from a cold no move to a lead that came through another door", async () => {
    tenant = own;
    await run([NO]);
    const c = await db.company.findFirstOrThrow({ where: { name: { startsWith: MARK } }, include: { contacts: true } });
    const lead = await db.lead.create({ data: { tenantId: own, companyId: c.id, contactId: c.contacts[0].id, subject: MARK, status: "new", source: "web_form", sourceApp: "landing", channel: "landing", receivedDate: new Date() } });
    await run([NO, YES]);
    expect(await db.interaction.count({ where: { leadId: lead.id, type: "email" } })).toBe(3);
  });

  it("an opt-out is suppressed also when a polite mail follows it, or when the address is one we would refuse", async () => {
    tenant = own;
    await run([STOP, ["koszi", "other", "Köszönöm."]]);
    expect(await suppressed()).toBe(1);
    person += "b";
    await run([STOP], { email: "info@építő-nemleges" });
    expect(await suppressed("info@építő-nemleges")).toBe(1);
  });

  it("a lead the old sync closed opens again when the person turns hot", async () => {
    const id = await worked({ status: "lost", outcome: "lost", lostReason: "no_need", customFields: { explee: { intent: "not_interested", saidNo: true } } });
    await db.leadStatusHistory.create({ data: { tenantId: 1, leadId: id, fromStatus: "new", toStatus: "lost", event: "lead_lost", actorAgentId: "explee", at: yesterday } });
    await run([NO, YES]);
    expect(await db.lead.findUnique({ where: { id } })).toMatchObject({ outcome: "open", status: "new" });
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
