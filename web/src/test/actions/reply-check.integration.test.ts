// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Replies waiting for a check, on a real database: who waits, both answers, two clicks at once, another tenant,
 * and that every call list agrees. Skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Válasz";
const EMAIL = "it-reply-check@example.test";

const actor = vi.hoisted(() => ({ userId: null as number | null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));
vi.mock("@/lib/tenant-settings", async (orig) => ({ ...(await orig<object>()), setTenantSettings: vi.fn() }));
vi.mock("@/lib/integrations/explee", async (orig) => ({ ...(await orig<object>()), getExpleeCreds: async () => ({ apiKey: "test", projectId: 71 }) }));
vi.mock("@/lib/leads/api", async (orig) => ({ ...(await orig<object>()), leadApiCtx: async () => ({ ctx: { tenantId: 1, userId: null, actor: "agent", actorAgentId: "other-app" } }) }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<object>()),
  getActor: async () => ({ userId: actor.userId }), requireCrmUser: async () => null,
  userLeadCtx: async (tenantId: number) => (actor.userId == null ? { error: "nincs jogosultság" } : { tenantId, userId: actor.userId, actor: "user" }),
}));

describe.skipIf(!enabled)("replies waiting for a check (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let act: typeof import("@/app/actions/reply-check");
  let rc: typeof import("@/lib/leads/reply-check");
  let sweep: typeof import("@/lib/leads/lifecycle-sweep");
  let queue: typeof import("@/app/(app)/leads/queue/queue-data");
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let getDriveQueue: (typeof import("@/lib/leads/drive"))["getDriveQueue"];
  let runAutomations: (typeof import("@/lib/automations/engine"))["runAutomations"];
  let userId: number;
  let tenant2: number;
  const DAY = 86_400_000;
  const yesterday = new Date(Date.now() - DAY);

  const wipe = async () => {
    await db.campaign.deleteMany({ where: { name: { startsWith: MARK } } });
    const leads = { lead: { OR: [{ subject: { startsWith: MARK } }, { company: { name: { startsWith: MARK } } }] } };
    await db.task.deleteMany({ where: leads });
    await db.interaction.deleteMany({ where: leads });
    await db.lead.deleteMany({ where: { OR: [{ subject: { startsWith: MARK } }, { company: { name: { startsWith: MARK } } }] } });
    const own = { company: { name: { startsWith: MARK } } };
    await db.interaction.deleteMany({ where: { OR: [own, { person: { lastName: MARK } }] } });
    await db.contact.deleteMany({ where: own });
    await db.deal.deleteMany({ where: own });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
  };
  const clean = async () => {
    await wipe();
    await db.user.deleteMany({ where: { email: EMAIL } });
    await db.tenant.deleteMany({ where: { name: MARK } });
  };
  /** As the new sync saves it: nothing but the lead and the thread. */
  const reply = (intent: string | null, over: object = {}) => db.lead.create({
    data: {
      tenantId: 1, assignedToId: userId, subject: `${MARK} ${intent}`, status: "new", source: "explee", sourceApp: "explee",
      customFields: { explee: { intent } }, createdAt: new Date(Date.now() - 5 * DAY), ...over,
    },
  });
  /** With a far date: another suite counts the unassigned leads that have none. */
  const unassigned = { assignedToId: null, nextDue: new Date(Date.now() + 30 * DAY) };
  /** As the sync saved it before this check existed: call task, due date, and the morning sweep already ran on it. */
  const oldReply = async (intent: string, over: object = {}) => {
    const l = await reply(intent, { ...over, nextAction: "Első hívás (SLA)", nextDue: yesterday });
    await db.leadStatusHistory.createMany({ data: ["lead_created", "sla_missed"].map((event) => ({ tenantId: 1, leadId: l.id, toStatus: "new", event, at: yesterday })) });
    const task = (title: string, setMembership: string[]) =>
      db.task.create({ data: { tenantId: 1, leadId: l.id, assignedToId: userId, title: `${MARK} ${title}`, type: "call", status: "created", dueDate: yesterday, setMembership } });
    await task("első hívás", ["w2_lifecycle"]);
    await task("szabály hívása", []); // what a lead_created rule made
    return l;
  };
  const waits = async (id: number) => (await rc.findHeldReplies(db, 1, id)).length === 1;
  const openTasks = (leadId: number) => db.task.findMany({ where: { leadId, status: "created" } });

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    act = await import("@/app/actions/reply-check");
    rc = await import("@/lib/leads/reply-check");
    sweep = await import("@/lib/leads/lifecycle-sweep");
    queue = await import("@/app/(app)/leads/queue/queue-data");
    ({ getToday } = await import("@/app/(app)/_today/queries"));
    ({ getDriveQueue } = await import("@/lib/leads/drive"));
    ({ runAutomations } = await import("@/lib/automations/engine"));
    await clean();
    tenant2 = (await db.tenant.create({ data: { name: MARK, slug: "it-reply-check" } })).id;
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: EMAIL, passwordHash: "x" } })).id;
  });
  beforeEach(async () => { await wipe(); actor.userId = userId; vi.mocked(runAutomations).mockClear(); });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  it("waits by its stored intent, new or from before the check; never when hot, from a form, or worked on", async () => {
    // A task with no lead must not empty the list (NOT IN with a NULL).
    const loose = await db.task.create({ data: { tenantId: 1, title: `${MARK} lead nélkül`, type: "meeting" } });
    for (const i of ["email_changed", "recipient_gone", "new_word", null]) expect(await waits((await reply(i)).id), String(i)).toBe(true);
    expect(await waits((await reply("x", { customFields: undefined })).id)).toBe(true);
    expect(await waits((await oldReply("recipient_gone")).id)).toBe(true);

    expect(await waits((await reply("hot_lead")).id)).toBe(false);
    expect(await waits((await reply("email_changed", { customFields: { explee: { intent: "email_changed", hot: true } } })).id)).toBe(false);
    expect(await waits((await reply("email_changed", { sourceApp: "landing" })).id)).toBe(false);
    expect(await waits((await reply("email_changed", { sourceApp: null })).id)).toBe(false);
    expect(await waits((await reply("email_changed", { attempts: 1 })).id)).toBe(false);
    expect(await waits((await reply("email_changed", { status: "contacting" })).id)).toBe(false);

    const called = await reply("email_changed");
    await db.interaction.create({ data: { tenantId: 1, leadId: called.id, type: "call", outcome: "no_answer" } });
    expect(await waits(called.id)).toBe(false);
    const reopened = await reply("email_changed"); // moved and moved back
    await db.leadStatusHistory.create({ data: { tenantId: 1, leadId: reopened.id, fromStatus: "lost", toStatus: "new", event: "lead_reopened" } });
    expect(await waits(reopened.id)).toBe(false);
    const booked = await reply("email_changed");
    await db.task.create({ data: { tenantId: 1, leadId: booked.id, title: `${MARK} visszahívás`, type: "call", setMembership: ["callback"] } });
    expect(await waits(booked.id)).toBe(false);
    await db.task.delete({ where: { id: loose.id } });
  });

  it("a booked meeting or a call task ticked done ends the waiting; an open call task does not", async () => {
    const task = (leadId: number, over: object) => db.task.create({ data: { tenantId: 1, leadId, title: `${MARK} feladat`, type: "call", status: "created", ...over } });
    const meeting = await reply("email_changed");
    const call = await reply("email_changed");
    const t = await task(call.id, {});
    expect([await waits(meeting.id), await waits(call.id)]).toEqual([true, true]);
    await task(meeting.id, { type: "meeting", startsAt: new Date(Date.now() + DAY) });
    await db.task.update({ where: { id: t.id }, data: { status: "done", completedAt: new Date() } });
    expect([await waits(meeting.id), await waits(call.id)]).toEqual([false, false]);
  });

  it("the leads-by-stage audience of a campaign leaves it out", async () => {
    const { loadLeadAudience } = await import("@/lib/campaigns/service");
    const lead = async (intent: string) => {
      const company = await db.company.create({ data: { tenantId: tenant2, name: `${MARK} ${intent} Kft.` } });
      return reply(intent, { tenantId: tenant2, assignedToId: null, companyId: company.id });
    };
    await lead("email_changed");
    await lead("hot_lead");
    const c = await db.campaign.create({
      data: {
        tenantId: tenant2, name: `${MARK} kampány`, slug: `it-reply-check-stage-${Date.now()}`, status: "draft", kind: "sequence",
        audience: { source: "leads_by_stage", stages: ["new"] }, steps: { create: [{ tenantId: tenant2, position: 1, channel: "call" }] },
      },
    });
    expect(await loadLeadAudience({ tenantId: tenant2, userId: null } as never, c.slug, { dry_run: true, batch: "it" })).toMatchObject({ ok: true, summary: { leads: 1 } });
  });

  it("is on no call list, in no late count and gets no escalation, but it is listed with its text", async () => {
    const old = await oldReply("recipient_gone");
    const hot = await reply("hot_lead", { nextDue: yesterday });
    await db.interaction.createMany({
      data: [
        { tenantId: 1, leadId: old.id, type: "email", direction: "outbound", notes: "Ajánlatunk", occurredAt: yesterday },
        { tenantId: 1, leadId: old.id, type: "email", direction: "inbound", notes: "Re: Ajánlat\n\nMár nem itt dolgozik.\n\n> Jó napot!", occurredAt: yesterday },
      ],
    });
    const today = await getToday(userId, new Date());
    // Other suites share tenant 1 at the same time: look only at our own rows.
    const listed = today.leads.map((l) => l.id);
    expect([listed.includes(hot.id), listed.includes(old.id)]).toEqual([true, false]);
    expect(today.callbacks.filter((c) => c.leadId === old.id)).toEqual([]);
    expect([today.checks.length, today.moreChecks]).toEqual([1, 0]);
    expect(today.checks[0]).toMatchObject({ id: old.id, text: "Már nem itt dolgozik." });

    const held = await rc.heldLeadIds(1);
    const mine = { assignedToId: userId, tenantId: 1 };
    expect(await db.task.count({ where: { ...mine, AND: [rc.notHeldContact(held)] } })).toBe(0);
    expect((await queue.getQueueRows(userId, 1)).map((r) => [r.id, r.held ?? false]).sort()).toEqual([[old.id, true], [hot.id, false]].sort());
    expect((await queue.getQueueRows(userId, 1, 50, true)).map((r) => r.id)).toEqual([hot.id]);
    const drive = (await getDriveQueue(1, 1000)).map((l) => l.id);
    expect([drive.includes(old.id), drive.includes(hot.id)]).toEqual([false, true]);
  });

  it("the morning sweep does not escalate it and the digest does not name it", async () => {
    const there = { tenantId: tenant2, assignedToId: null };
    const fresh = await reply("email_changed", there); // five days old, no due date: a normal lead would escalate
    const late = await reply("recipient_gone", { ...there, nextDue: yesterday });
    const hot = await reply("hot_lead", { ...there, assignedToId: userId, nextDue: yesterday });
    expect(await sweep.runLifecycleSweep(tenant2)).toMatchObject({ slaEscalated: 1, errors: 0 });
    expect(await db.leadStatusHistory.findMany({ where: { leadId: { in: [fresh.id, late.id, hot.id] } }, select: { leadId: true } })).toEqual([{ leadId: hot.id }]);
    const digest = await sweep.getDailyDigest(tenant2);
    expect(digest.overdue.map((l) => l.id)).toEqual([hot.id]);
    expect(digest.noNextAction).toEqual([]);
  });

  it("a colleague's waiting reply is not on my page while I have leads of my own", async () => {
    await reply("hot_lead");
    const free = await reply("email_changed", unassigned);
    const other = await db.user.create({ data: { tenantId: 1, name: MARK, email: `2-${EMAIL}`, passwordHash: "x" } });
    const theirs = await reply("email_changed", { assignedToId: other.id });
    expect((await getToday(userId, new Date())).checks.map((c) => c.id)).toEqual([free.id]);
    await db.lead.delete({ where: { id: theirs.id } });
    await db.user.delete({ where: { id: other.id } });
  });

  it("yes: one call task due from now, history says who, automations run once, and the next sync cannot undo it", async () => {
    const l = await reply("email_changed");
    const both = await Promise.all([act.confirmReply(l.id), act.confirmReply(l.id)]); // two clicks at once
    expect(both.filter((r) => "success" in r)).toHaveLength(1);
    const tasks = await openTasks(l.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].dueDate!.getTime()).toBeGreaterThan(Date.now());
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ status: "new", outcome: "open", nextDue: tasks[0].dueDate, assignedToId: userId });
    expect(await db.leadStatusHistory.findMany({ where: { leadId: l.id }, select: { event: true, actorUserId: true } })).toEqual([{ event: "reply_confirmed", actorUserId: userId }]);
    expect(runAutomations).toHaveBeenCalledTimes(1);
    expect(runAutomations).toHaveBeenCalledWith(expect.objectContaining({ type: "lead_created", leadId: l.id, skipActionTypes: expect.arrayContaining(["send_email"]) }));

    await db.lead.update({ where: { id: l.id }, data: { customFields: { explee: { intent: "email_changed", hot: false } } } }); // what a sync writes
    expect(await waits(l.id)).toBe(false);
  });

  it("yes on a lead from before the check: its late call is replaced, the rules do not run again", async () => {
    const l = await oldReply("email_changed");
    expect(await act.confirmReply(l.id)).toEqual({ success: true });
    const tasks = await openTasks(l.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].dueDate!.getTime()).toBeGreaterThan(Date.now());
    expect(runAutomations).not.toHaveBeenCalled();
  });

  it("no: closed as lost with the reason that fits, nothing left to call, nothing fired", async () => {
    const gone = await oldReply("recipient_gone");
    const other = await reply("new_word");
    expect(await act.dismissReply(gone.id)).toEqual({ success: true });
    expect(await act.dismissReply(other.id)).toEqual({ success: true });
    expect(await db.lead.findUnique({ where: { id: gone.id } })).toMatchObject({ status: "lost", outcome: "lost", lostReason: "invalid_contact" });
    expect(await db.lead.findUnique({ where: { id: other.id } })).toMatchObject({ outcome: "lost", lostReason: "unqualified" });
    expect(await openTasks(gone.id)).toEqual([]);
    expect(runAutomations).not.toHaveBeenCalled();
    expect(await act.confirmReply(gone.id)).toHaveProperty("error");
    expect(await db.lead.findUnique({ where: { id: gone.id } })).toMatchObject({ outcome: "lost" });
  });

  it("yes and no at the same moment: exactly one of them counts", async () => {
    for (let i = 0; i < 5; i++) {
      const l = await reply("email_changed");
      const [yes, no] = await Promise.all([act.confirmReply(l.id), act.dismissReply(l.id)]);
      expect(["success" in yes, "success" in no].filter(Boolean)).toHaveLength(1);
      const after = await db.lead.findUnique({ where: { id: l.id } });
      expect(after!.outcome).toBe("success" in yes ? "open" : "lost");
      expect(await openTasks(l.id)).toHaveLength("success" in yes ? 1 : 0);
    }
  });

  it("refuses without a CRM user, on another tenant's lead, on a normal lead and on a bad id", async () => {
    const mine = await reply("email_changed");
    const alien = await reply("email_changed", { tenantId: tenant2, assignedToId: null });
    const hot = await reply("hot_lead");
    for (const f of [act.confirmReply, act.dismissReply]) {
      for (const id of [alien.id, hot.id, 0, 1.5, "1" as never]) expect(await f(id)).toHaveProperty("error");
      actor.userId = null;
      expect(await f(mine.id)).toEqual({ error: "nincs jogosultság" });
      actor.userId = userId;
    }
    for (const l of [mine, alien, hot]) {
      expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "open", nextDue: null });
      expect(await openTasks(l.id)).toEqual([]);
    }
  });

  /** Company, person and a waiting reply of theirs. */
  const withPerson = async (over: object = {}, make: (intent: string, over?: object) => PromiseLike<{ id: number }> = reply) => {
    const company = await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.` } });
    const person = await db.person.create({ data: { tenantId: 1, firstName: "Elek", lastName: MARK } });
    const contact = await db.contact.create({ data: { tenantId: 1, companyId: company.id, personId: person.id } });
    const lead = await make("email_changed", { companyId: company.id, contactId: contact.id, ...over });
    return { company, person, contact, lead };
  };

  it.each(["company", "person"] as const)("a call logged on the %s page after the reply ends the waiting, an older one or an agent's does not", async (where) => {
    // A call on the company page counts for a lead that already had its first call set up.
    const { company, person, lead } = await withPerson({}, where === "company" ? oldReply : reply);
    const on = where === "company" ? { companyId: company.id } : { personId: person.id };
    const call = (over: object) => db.interaction.create({ data: { tenantId: 1, type: "call", userId, occurredAt: new Date(), ...on, ...over } });
    await call({ occurredAt: new Date(Date.now() - 40 * DAY) }); // logged now, happened long before
    await call({ userId: null });
    await call({ type: "note" });
    await call({ tenantId: tenant2 });
    expect(await waits(lead.id)).toBe(true);
    await call({});
    expect(await waits(lead.id)).toBe(false);
  });

  it("a call on the company page leaves a new reply waiting: it has no call task to fall back on", async () => {
    const { company, lead } = await withPerson();
    await db.interaction.create({ data: { tenantId: 1, type: "call", userId, companyId: company.id, occurredAt: new Date() } });
    expect(await waits(lead.id)).toBe(true);
  });

  /** What saving the task form leaves behind (actions/tasks.ts updateTask). */
  const editCall = async (leadId: number, dueDate: Date, audited = true) => {
    const t = await db.task.findFirstOrThrow({ where: { leadId, type: "call" }, orderBy: { id: "asc" } });
    await db.task.update({ where: { id: t.id }, data: { dueDate } });
    if (audited) await db.auditLog.create({ data: { tenantId: 1, actorUserId: "00000000-0000-4000-8000-000000000001", action: "update", entityType: "task", entityId: t.id, changes: { before: { dueDate: yesterday }, after: { dueDate } } } });
    return t.id;
  };

  it("a call whose date a person edited ends the waiting; the system's own task writes do not", async () => {
    const l = await oldReply("email_changed");
    const t = await db.task.findFirstOrThrow({ where: { leadId: l.id } });
    await db.auditLog.create({ data: { tenantId: 1, actorAgentId: "rule", action: "update", entityType: "task", entityId: t.id, changes: {} } });
    await db.auditLog.create({ data: { tenantId: 1, actorUserId: "u", action: "update", entityType: "lead", entityId: t.id, changes: {} } });
    expect(await waits(l.id)).toBe(true);
    const agreed = new Date(Date.now() + 9 * DAY);
    const id = await editCall(l.id, agreed);
    expect(await waits(l.id)).toBe(false);
    expect(await act.confirmReply(l.id)).toHaveProperty("error");
    expect(await act.dismissReply(l.id)).toHaveProperty("error");
    expect(await db.task.findUnique({ where: { id } })).toMatchObject({ status: "created", dueDate: agreed });
    await db.auditLog.deleteMany({ where: { entityType: { in: ["task", "lead"] }, entityId: t.id } });
  });

  it("an agreed date survives a yes that comes before its audit row is written", async () => {
    const l = await oldReply("email_changed");
    const agreed = new Date(Date.now() + 9 * DAY);
    const id = await editCall(l.id, agreed, false);
    expect(await act.confirmReply(l.id)).toEqual({ success: true });
    expect((await openTasks(l.id)).map((t) => [t.id, t.dueDate])).toEqual([[id, agreed]]);
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ nextDue: agreed });
  });

  it("a good campaign reply from the same company starts the waiting lead", async () => {
    const { recordOutcome } = await import("@/lib/campaigns/service");
    const { company, lead } = await withPerson();
    const c = await db.campaign.create({
      data: { tenantId: 1, name: `${MARK} kampány`, slug: `it-reply-check-${Date.now()}`, status: "running", kind: "cold_email", steps: { create: [{ tenantId: 1, position: 1, channel: "email" }] } },
    });
    const m = await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId: company.id, state: "queued" } });
    expect(await recordOutcome({ tenantId: 1, userId }, c.slug, { member_id: m.id, outcome: "reply_positive" } as never)).not.toHaveProperty("error");
    expect(await waits(lead.id)).toBe(false);
    expect(await openTasks(lead.id)).toHaveLength(1);
    expect(await db.lead.count({ where: { companyId: company.id } })).toBe(1);
  });

  it("a good campaign reply that only moves the member to its call step: the lead is the one place that says call", async () => {
    const { recordOutcome, dailyList } = await import("@/lib/campaigns/service");
    const { company, person, contact, lead } = await withPerson();
    await db.contact.update({ where: { id: contact.id }, data: { phone: "+36 1 000 0000" } });
    const c = await db.campaign.create({
      data: {
        tenantId: 1, name: `${MARK} kampány`, slug: `it-reply-check-call-${Date.now()}`, status: "running", kind: "sequence",
        steps: { create: [{ tenantId: 1, position: 1, channel: "email" }, { tenantId: 1, position: 2, channel: "call", audienceRule: "replied" }] },
      },
    });
    const m = await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId: company.id, personId: person.id, state: "queued" } });
    expect(await recordOutcome({ tenantId: 1, userId }, c.slug, { member_id: m.id, outcome: "reply_positive" } as never)).not.toHaveProperty("error");
    expect(await db.campaignMember.findUnique({ where: { id: m.id } })).toMatchObject({ state: "queued", stepPosition: 2 });
    const list = await dailyList(1, c.slug);
    const calls = { campaign: "items" in list ? list.items.length : -1, lead: (await openTasks(lead.id)).length };
    expect(calls).toEqual({ campaign: 0, lead: 1 });
    expect((await getDriveQueue(1, 1000)).filter((l) => l.id === lead.id)).toHaveLength(1);
    expect(await waits(lead.id)).toBe(false);
  });

  type Msg = { intent: string | null; ts: string | null; body_text?: string };
  interface Thread { key: string; campaign?: number; intent: string | null; onHotList?: boolean; messages?: Msg[]; email?: string; company?: string }
  /** One run of the real sync, full, over these threads in this order. */
  const syncAll = async (...threads: Thread[]) => {
    const { syncExplee } = await import("@/lib/leads/explee-sync");
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    const at = new Date().toISOString();
    const id = (t: Thread) => ({ person_id: t.key, campaign_id: t.campaign ?? 5 });
    const f = async (input: URL | string) => {
      const u = new URL(String(input));
      if (u.pathname.endsWith("/autogtm/campaigns")) return json({ campaigns: [{ id: 5, name: MARK }, { id: 6, name: `${MARK} 2` }] });
      if (u.pathname.endsWith("/hot-leads")) return json({ leads: threads.filter((t) => t.onHotList).map((t) => ({ ...id(t), why_hot: "Érdekel" })), has_more: false });
      if (u.pathname.endsWith("/71/inbox")) {
        return json({ contacts: u.searchParams.get("tab") === "need_reply" ? threads.map((t) => ({ ...id(t), latest_intent: t.intent, reply_count: 1, latest_reply_at: at })) : [], has_more: false });
      }
      const t = threads.find((x) => u.pathname.endsWith(`/campaigns/${x.campaign ?? 5}/inbox/${x.key}`))!;
      return json({
        latest_intent: t.intent, can_reply: true, lead: { name: `Teszt ${MARK}`, email: t.email, company_name: t.company },
        messages: (t.messages ?? []).map((m, i) => ({ id: `${t.key}-${t.campaign ?? 5}-${i}`, type: "reply", body_text: "Válasz", ...m })),
      });
    };
    return syncExplee(1, f as typeof fetch, true);
  };
  const sync = (key: string, intent: string | null, onHotList = intent === "hot_lead", messages: Msg[] = []) => syncAll({ key, intent, onHotList, messages });
  const tracked = (key: string, over: object = {}) => reply("email_changed", { threadKey: `app~explee~idem~explee~5~${key}`, ...over });

  it("a dismissed reply that turns hot is reopened with exactly one call, however often the sync runs", async () => {
    const l = await tracked("rc1");
    expect(await act.dismissReply(l.id)).toEqual({ success: true });
    expect(await sync("rc1", "email_changed")).toMatchObject({ errors: 0 });
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost" });

    expect((await Promise.all([sync("rc1", "hot_lead"), sync("rc1", "hot_lead")])).map((r) => "errors" in r && r.errors)).toEqual([0, 0]);
    expect(await sync("rc1", "email_changed", true)).toMatchObject({ errors: 0 });
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ status: "new", outcome: "open", lostReason: null, closedAt: null });
    expect(await openTasks(l.id)).toHaveLength(1);
    expect(await waits(l.id)).toBe(false);
    expect(await db.leadStatusHistory.count({ where: { leadId: l.id, event: "inbound_received" } })).toBe(1);
    expect(runAutomations).not.toHaveBeenCalled();

    // From before the check, with its old call tasks: one call as well.
    const old = await oldReply("email_changed", { threadKey: "app~explee~idem~explee~5~rc5", assignedToId: null });
    await act.dismissReply(old.id);
    await sync("rc5", "hot_lead");
    expect(await db.lead.findUnique({ where: { id: old.id } })).toMatchObject({ outcome: "open", status: "new" });
    expect(await openTasks(old.id)).toHaveLength(1);

    // Closed again, now by hand: that decision stands.
    const { changeLeadStatus } = await import("@/lib/leads/service");
    await changeLeadStatus(l.id, "lost", { tenantId: 1, userId, actor: "user" }, { event: "lead_lost", lostReason: "price", fireAutomations: false });
    await sync("rc1", "hot_lead");
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost", lostReason: "price" });
  });

  it("a no outlives every neutral mail after it; only a new hot reply opens the lead again", async () => {
    const l = await tracked("rc6");
    await act.dismissReply(l.id);
    await sync("rc6", "not_interested", true); // hot and then no, between two runs
    for (const later of ["auto_reply", "question", "email_changed", "auto_reply"]) {
      expect(await sync("rc6", later, true)).toMatchObject({ errors: 0 });
      expect([later, (await db.lead.findUnique({ where: { id: l.id } }))!.outcome]).toEqual([later, "lost"]);
    }
    await sync("rc6", "hot_lead");
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "open", status: "new" });
    expect(await openTasks(l.id)).toHaveLength(1);
  });

  /** Replies in a thread, oldest first, all written before anything the test does now. */
  const wrote = (...intents: (string | null)[]) => intents.map((intent, i) => ({ intent, ts: new Date(Date.now() - (30 - i) * DAY).toISOString() }));

  /** What an earlier sync saved of these mails. */
  const seen = (leadId: number, key: string, messages: Msg[]) => db.interaction.createMany({
    data: messages.map((m, i) => ({ tenantId: 1, leadId, type: "email", direction: "inbound", notes: "Válasz", callId: `explee:${key}-5-${i}`, actorAgentId: "explee", occurredAt: m.ts ? new Date(m.ts) : yesterday })),
  });
  const now = (intent: string, plus = 0) => ({ intent, ts: new Date(Date.now() + plus).toISOString() });
  const state = async (id: number) => [(await db.lead.findUnique({ where: { id } }))!.outcome, (await openTasks(id)).length];
  const byHand = async (id: number, to: "new" | "lost") => {
    const { changeLeadStatus } = await import("@/lib/leads/service");
    expect(await changeLeadStatus(id, to, { tenantId: 1, userId, actor: "user" }, { event: to === "new" ? "lead_reopened" : "lead_lost", ...(to === "lost" ? { lostReason: "price" as const } : {}), fireAutomations: false })).not.toHaveProperty("error");
  };

  it("a hot reply the last sync had already saved opens nothing, even when it is newer than the no", async () => {
    const { changeLeadStatus } = await import("@/lib/leads/service");
    const l = await tracked("rc13", { customFields: { explee: { intent: "hot_lead", hot: true, syncedAt: yesterday.toISOString() } } });
    await changeLeadStatus(l.id, "lost", { tenantId: 1, userId: null, actor: "agent", actorAgentId: "explee" }, { event: "lead_lost", lostReason: "no_need", fireAutomations: false });
    const thread = [...wrote("not_interested"), now("hot_lead")];
    await seen(l.id, "rc13", thread);
    for (const latest of ["hot_lead", "question"]) await sync("rc13", latest, true, thread);
    expect(await state(l.id)).toEqual(["lost", 0]);
  });

  describe("one person in two campaigns", () => {
    const email = "ketto@pelda.example.test";
    /** Lead of campaign 5; the thread in campaign 6 finds it by e-mail. */
    const both = async (n: string) => {
      const { contact, lead } = await withPerson({ threadKey: `app~explee~idem~explee~5~${n}` });
      await db.contact.update({ where: { id: contact.id }, data: { email } });
      return lead;
    };
    const t = (key: string, campaign: number, messages: Msg[]): Thread => ({ key, campaign, email, messages, intent: messages.at(-1)!.intent });
    /** In this order. The hot list is always read first, so the hot thread is on it only when it goes first. */
    const inOrder = (flip: boolean, a: Thread, b: Thread) => (flip ? [b, a] : [{ ...a, onHotList: true }, b]);

    it.each([[[]], [["question"]], [["auto_reply"]]])("no then hot in one, a newer no in the other (then %o): the no wins, in both read orders", async (onTop) => {
      for (const flip of [false, true]) {
        for (const start of ["waiting", "held", "the newer no first"]) {
          const key = `two${flip ? 1 : 0}${onTop.join("")}${start.replaceAll(" ", "")}`;
          const l = await both(key);
          const [no1, hot2, no3, ...top] = [now("not_interested"), now("hot_lead", 1000), now("not_interested", 2000), ...onTop.map((x) => now(x, 3000))];
          const a = t(key, 5, [no1, hot2]);
          const b = t(key, 6, [no3, ...top]);
          if (start === "held") await syncAll(t(key, 5, [no1]));
          if (start === "the newer no first") await syncAll(b);
          for (let run = 0; run < 3; run++) {
            expect(await syncAll(...inOrder(flip, a, b))).toMatchObject({ errors: 0 });
            expect([start, flip, run, (await state(l.id))[0], await waits(l.id)]).toEqual([start, flip, run, "open", true]);
          }
          await db.lead.update({ where: { id: l.id }, data: { contactId: null } }); // the next round's e-mail must not find it
        }
      }
    });

    it("a hot reply newer than the other campaign's no wins, in both read orders", async () => {
      for (const flip of [false, true]) {
        const key = `hot${flip ? 1 : 0}`;
        const l = await both(key);
        const a = t(key, 5, [now("hot_lead", 2000)]);
        const b = t(key, 6, [now("not_interested")]);
        for (let run = 0; run < 2; run++) await syncAll(...inOrder(flip, a, b));
        expect([flip, ...(await state(l.id))]).toEqual([flip, "open", 1]);
        await db.lead.update({ where: { id: l.id }, data: { contactId: null } });
      }
    });
  });

  /** As the sync before this rule left it: closed on a no, with the mails saved. */
  const closedBefore = async (key: string, messages: Msg[]) => {
    const { changeLeadStatus } = await import("@/lib/leads/service");
    const no = messages.at(-1)!;
    const l = await tracked(key, { customFields: { explee: { intent: no.intent, saidNo: true, noAt: Date.parse(no.ts!) } } });
    await seen(l.id, key, messages);
    await changeLeadStatus(l.id, "lost", { tenantId: 1, userId: null, actor: "agent", actorAgentId: "explee" }, { event: "lead_lost", lostReason: "no_need", fireAutomations: false });
    return l;
  };

  it("a call a person logged on the closed lead counts as a change: no hot reply opens it", async () => {
    const { logLeadCallOutcome } = await import("@/lib/leads/service");
    const l = await closedBefore("rc14", wrote("not_interested"));
    expect(await logLeadCallOutcome(l.id, { outcome: "no_answer", note: "Nem vette fel" }, { tenantId: 1, userId, actor: "user" })).not.toHaveProperty("error");
    await sync("rc14", "hot_lead", true, [...wrote("not_interested"), now("hot_lead")]);
    expect(await state(l.id)).toEqual(["lost", 0]);
  });

  it.each([[[]], [["question"]], [["auto_reply"]]])("a new no (then %o) holds a lead that is on the call list, and one a person confirmed; closed and reopened by hand it stays open", async (onTop) => {
    for (const start of ["hot", "confirmed"]) {
      const key = `no${start}${onTop.join("")}`;
      const l = await tracked(key);
      const first = [now(start === "hot" ? "hot_lead" : "question")];
      await sync(key, first[0].intent, false, first);
      if (start === "confirmed") expect(await act.confirmReply(l.id)).toEqual({ success: true });
      expect(await state(l.id)).toEqual(["open", 1]);

      const thread = [...first, now("not_interested", 1000), ...onTop.map((x) => now(x, 2000))];
      const latest = thread.at(-1)!.intent;
      expect(await sync(key, latest, false, thread)).toMatchObject({ errors: 0 });
      expect([start, ...(await state(l.id)), await waits(l.id)]).toEqual([start, "open", 1, true]);

      await byHand(l.id, "lost");
      await byHand(l.id, "new");
      for (let run = 0; run < 2; run++) await sync(key, latest, start === "hot", thread);
      expect([start, ...(await state(l.id)), await waits(l.id)]).toEqual([start, "open", 1, false]);
    }
  });

  /** On nobody's list: Ma, the queue and its API, the car list, the callback strip, a campaign's audience filter. */
  const callable = async (id: number) => {
    const today = await getToday(userId, new Date());
    const { CallbackStrip } = await import("@/app/(app)/leads/CallbackStrip");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const strip = await CallbackStrip({ userId });
    return Object.entries({
      ma: today.leads.some((l) => l.id === id), tasks: (await db.task.count({ where: { leadId: id, type: { in: ["call", "email"] }, status: "created", AND: [rc.notHeldContact(await rc.heldLeadIds(1))] } })) > 0,
      todo: (await db.task.findMany({ where: { id: { in: today.tasks.map((t) => t.id) }, type: "email" }, select: { leadId: true } })).some((t) => t.leadId === id), scheduled: today.callbacks.some((c) => c.leadId === id),
      api: (await queue.getQueueRows(null, 1, 1000, true)).some((r) => r.id === id),
      list: (await queue.getQueueRows(null, 1, 1000)).some((r) => r.id === id && !r.held),
      car: (await getDriveQueue(1, 1000)).some((l) => l.id === id),
      strip: strip != null && renderToStaticMarkup(strip).includes(`/leads/${id}"`),
    }).filter(([, on]) => on).map(([where]) => where);
  };
  /** Everything about the lead a person made: a sync may change none of it on a held lead. */
  const work = async (id: number) => {
    const l = await db.lead.findUniqueOrThrow({ where: { id }, select: { status: true, outcome: true, nextAction: true, nextDue: true, recallDate: true, attempts: true, assignedToId: true, statusEnteredAt: true } });
    return JSON.stringify([l, await db.task.findMany({ where: { leadId: id }, orderBy: { id: "asc" } }), await db.leadStatusHistory.findMany({ where: { leadId: id }, orderBy: { id: "asc" } })]);
  };

  describe("a new no holds every lead we already have", () => {
    /** A hot lead on the call list, then a no by mail that no sync has read yet. */
    const saidNoUnread = async (key: string, noAt: string | null = yesterday.toISOString()) => {
      const l = await tracked(key);
      const first = [{ intent: "hot_lead", ts: new Date(Date.now() - 2 * DAY).toISOString() }];
      await sync(key, "hot_lead", true, first);
      expect(await state(l.id)).toEqual(["open", 1]);
      return { l, thread: [...first, { intent: "not_interested", ts: noAt, body_text: "Köszönjük, nem kérjük." }] };
    };
    const call = async (id: number, outcome: string, over: object = {}) => {
      const { logLeadCallOutcome } = await import("@/lib/leads/service");
      expect(await logLeadCallOutcome(id, { outcome, note: "Beszéltünk", ...over }, { tenantId: 1, userId, actor: "user" })).not.toHaveProperty("error");
    };
    const move = async (id: number, to: string, opts: object = {}, by: object = { userId, actor: "user" }) => {
      const { changeLeadStatus } = await import("@/lib/leads/service");
      expect(await changeLeadStatus(id, to, { tenantId: 1, ...by } as never, { fireAutomations: false, ...opts })).not.toHaveProperty("error");
    };
    const callbackAt = new Date(Date.now() + 5 * DAY);
    const qualified = { event: "call_qualified", nextAction: "Ajánlat", nextDue: callbackAt, offerType: "service" };
    const history = (id: number, event: string, toStatus: string, at: Date) => db.leadStatusHistory.create({ data: { tenantId: 1, leadId: id, fromStatus: "contacting", toStatus, event, actorUserId: userId, at } });
    const task = (id: number, over: object = {}) => db.task.create({ data: { tenantId: 1, leadId: id, assignedToId: userId, title: `${MARK} hívás`, type: "call", status: "created", dueDate: new Date(), setMembership: ["callback"], ...over } });
    const audited = (entityType: string, entityId: number) => db.auditLog.create({ data: { tenantId: 1, actorUserId: "00000000-0000-4000-8000-000000000001", action: "update", entityType, entityId, changes: { before: {}, after: {} } } });
    const longAgo = new Date(Date.now() - 4 * DAY);
    /** `start` runs into our lock on the lead; `write` is saved while it waits there. */
    const whileLocked = async <T,>(id: number, start: () => Promise<T>, write: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<unknown>) => {
      let running!: Promise<T>;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${id} FOR UPDATE`;
        running = start();
        await new Promise((r) => setTimeout(r, 700));
        await write(tx);
      });
      return running;
    };


    const cases: [string, (id: number) => Promise<unknown>][] = [
      ["untouched", async () => undefined],
      ["only a yes on the check", (id) => history(id, "reply_confirmed", "new", new Date())],
      ["a rule's task", (id) => task(id, { setMembership: [] })],
      ["an e-mail to write", (id) => task(id, { type: "email", setMembership: [], title: `${MARK} levél` })],
      ["callback edited after the no", async (id) => { const t = await task(id, { createdAt: longAgo }); await db.task.update({ where: { id: t.id }, data: { description: "új leírás" } }); }],
      ["calendar tag change", async (id) => { const t = await task(id, { createdAt: longAgo }); await db.task.update({ where: { id: t.id }, data: { setMembership: ["callback", "gcal:proba"] } }); }],
      ["visit booked", (id) => task(id, { type: "meeting", setMembership: [], startsAt: callbackAt, dueDate: callbackAt, bookingKind: "demo" })],
      ["reopened by Szakasz váltása", async (id) => { await byHand(id, "lost"); await move(id, "new"); }],
      ["callback from a recorded call", async (id) => {
        const { scheduleCallback } = await import("@/lib/leads/callback");
        const d = callbackAt.toISOString().slice(0, 10);
        await db.interaction.create({ data: { tenantId: 1, leadId: id, type: "call", outcome: "transcribed", userId, occurredAt: new Date() } });
        expect(await scheduleCallback(1, id, { date: d, time: "10:00" }, undefined, userId)).not.toHaveProperty("error");
      }],
      ["phone no after phone yes", async (id) => { await call(id, "wants_offer"); await call(id, "no_answer"); }],
      ["wants an offer", (id) => call(id, "wants_offer")],
      ["callback asked for", (id) => call(id, "callback_requested", { callbackAt })],
      ["nobody answered", (id) => call(id, "no_answer")],
      ["spent attempts", async (id) => { await db.lead.update({ where: { id }, data: { status: "recall", recallDate: yesterday } }); await history(id, "attempts_exhausted", "recall", new Date()); }],
      ["card moved", (id) => move(id, "qualified", qualified)],
      ["moved before the no", (id) => history(id, "call_qualified", "qualified", longAgo)],
      ["moved by an app", (id) => move(id, "qualified", qualified, { userId: null, actor: "agent", actorAgentId: "other-app" })],
      ["company call list", (id) => db.interaction.create({ data: { tenantId: 1, leadId: id, type: "call", userId, outcome: "interested", occurredAt: new Date() } })],
      ["further on with no trace of who", (id) => db.lead.update({ where: { id }, data: { status: "qualified" } })],
      ["only edited", (id) => audited("lead", id)],
      ["call task edited", async (id) => audited("task", (await db.task.findFirstOrThrow({ where: { leadId: id } })).id)],
    ];
    it.each(cases)("%s: held with its no, callable nowhere, nothing of it changed; yes gives it back as it was", async (what, doIt) => {
      for (const onTop of [[], ["question"], ["auto_reply"]]) {
        const key = `munka${what}${onTop.join("")}`.replace(/[^a-z]/gi, "").toLowerCase();
        const { l, thread } = await saidNoUnread(key);
        await doIt(l.id);
        const before = await work(l.id);
        const listedBefore = await callable(l.id);
        const full = [...thread, ...onTop.map((x) => now(x))];
        for (let run = 0; run < 2; run++) expect(await sync(key, full.at(-1)!.intent, false, full)).toMatchObject({ errors: 0 });
        expect([await waits(l.id), await callable(l.id), await work(l.id)]).toEqual([true, [], before]);
        expect((await getToday(userId, new Date())).checks.find((c) => c.id === l.id)).toMatchObject({ text: "Köszönjük, nem kérjük.", saidNo: true });
        await sweep.runLifecycleSweep(1);
        expect(await work(l.id)).toBe(before);

        expect(await act.confirmReply(l.id)).toEqual({ success: true });
        expect(await act.confirmReply(l.id)).toHaveProperty("error"); // decided
        expect([await waits(l.id), await callable(l.id)]).toEqual([false, listedBefore]);
        const [, tasks, rows] = JSON.parse(await work(l.id));
        const [lead0, tasks0, rows0] = JSON.parse(before);
        expect([JSON.parse(await work(l.id))[0], tasks, rows.slice(0, -1)]).toEqual([lead0, tasks0, rows0]);
        expect(rows.at(-1)).toMatchObject({ event: "reply_confirmed", actorUserId: userId, fromStatus: lead0.status, toStatus: lead0.status });
        for (let run = 0; run < 2; run++) await sync(key, full.at(-1)!.intent, true, full);
        expect(await waits(l.id)).toBe(false); // this no is answered
        await sync(key, "not_interested", false, [...full, now("not_interested", 5000)]);
        expect(await waits(l.id)).toBe(true); // a newer one asks again
      }
      await db.auditLog.deleteMany({ where: { actorUserId: "00000000-0000-4000-8000-000000000001" } });
    }, 60_000);

    it("an undated no on a lead worked long ago is held too, once", async () => {
      const { l, thread } = await saidNoUnread("datumnelkul", null);
      await history(l.id, "call_qualified", "qualified", new Date(Date.now() - 300 * DAY));
      await sync("datumnelkul", "not_interested", false, thread);
      expect([await waits(l.id), await callable(l.id)]).toEqual([true, []]);
      await act.confirmReply(l.id);
      for (let run = 0; run < 2; run++) await sync("datumnelkul", "not_interested", false, thread);
      expect(await waits(l.id)).toBe(false);
    });

    it("a lead waiting for its first check stays there and shows the no; the yes starts its first call", async () => {
      const l = await tracked("elsoellenorzes");
      const first = [now("question")];
      await sync("elsoellenorzes", "question", false, first);
      const before = await work(l.id);
      expect(await sync("elsoellenorzes", "not_interested", false, [...first, { ...now("not_interested", 1000), body_text: "Mégsem kérjük." }])).toMatchObject({ held: 1 });
      expect([await waits(l.id), await work(l.id)]).toEqual([true, before]);
      expect((await getToday(userId, new Date())).checks.find((c) => c.id === l.id)).toMatchObject({ text: "Mégsem kérjük.", saidNo: true });
      expect(await act.confirmReply(l.id)).toEqual({ success: true });
      expect([await waits(l.id), ...(await state(l.id))]).toEqual([false, "open", 1]);
    });

    it("the sync's result says how many it held, and an old no counts for none", async () => {
      const a = await saidNoUnread("szamol1");
      const b = await saidNoUnread("szamol2");
      const threads = [{ key: "szamol1", intent: "not_interested", messages: a.thread }, { key: "szamol2", intent: "not_interested", messages: b.thread }];
      expect(await syncAll(...threads)).toMatchObject({ held: 2, errors: 0 });
      expect(await syncAll(...threads)).toMatchObject({ held: 0 });
      for (const { l } of [a, b]) await act.confirmReply(l.id);
      expect(await syncAll(...threads)).toMatchObject({ held: 0 });
      expect([await waits(a.l.id), await waits(b.l.id)]).toEqual([false, false]);
    });

    it("any move by a person into or out of lost answers it: a call that ends in no, then Szakasz váltása", async () => {
      const { l, thread } = await saidNoUnread("hivasnem");
      await sync("hivasnem", "not_interested", false, thread);
      expect(await waits(l.id)).toBe(true);
      await call(l.id, "not_interested", { lostReason: "no_need" });
      expect((await state(l.id))[0]).toBe("lost");
      await move(l.id, "new");
      await sync("hivasnem", "not_interested", false, thread);
      expect([(await state(l.id))[0], await waits(l.id)]).toEqual(["open", false]);
    });

    it("a close or a reopen by a person answers it, one by an app does not", async () => {
      const { changeLeadStatus } = await import("@/lib/leads/service");
      const byApp = (id: number, to: "new" | "lost") => changeLeadStatus(id, to, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "masik-app" }, { event: to === "new" ? "lead_reopened" : "lead_lost", ...(to === "lost" ? { lostReason: "price" as const } : {}), fireAutomations: false });
      for (const [key, close, reopen, still] of [["appapp", byApp, byApp, true], ["appember", byApp, byHand, false], ["emberapp", byHand, byApp, false]] as const) {
        const { l, thread } = await saidNoUnread(key);
        await sync(key, "not_interested", false, thread);
        await close(l.id, "lost");
        await reopen(l.id, "new");
        expect([key, (await state(l.id))[0], await waits(l.id)]).toEqual([key, "open", still]);
      }
    });

    it("a task without a type stays in the lists while the lead waits", async () => {
      const { l, thread } = await saidNoUnread("tipusnelkul");
      const t = await task(l.id, { type: null, setMembership: [], title: `${MARK} teendő` });
      await sync("tipusnelkul", "not_interested", false, thread);
      expect(await waits(l.id)).toBe(true);
      expect(await db.task.count({ where: { id: t.id, AND: [rc.notHeldContact(await rc.heldLeadIds(1))] } })).toBe(1);
    });

    it("every waiting check is reachable from Ma, a parked one too", async () => {
      const ids: number[] = [];
      for (let i = 0; i < 7; i++) {
        const { l, thread } = await saidNoUnread(`sok${i}`);
        if (i === 0) await db.lead.update({ where: { id: l.id }, data: { status: "recall", recallDate: callbackAt } });
        await sync(`sok${i}`, "not_interested", false, thread);
        ids.push(l.id);
      }
      const some = await getToday(userId, new Date());
      expect([some.checks.length, some.moreChecks]).toEqual([5, 2]);
      const all = await getToday(userId, new Date(), true);
      expect([all.checks.map((c) => c.id).sort(), all.moreChecks]).toEqual([ids.sort(), 0]);
    });

    it("a stage move waits for the lead before it touches the tasks: no deadlock with a click on the check", async () => {
      const { l } = await saidNoUnread("holtpont");
      await task(l.id, { setMembership: [] });
      const { changeLeadStatus } = await import("@/lib/leads/service");
      const r = await whileLocked(l.id, () => changeLeadStatus(l.id, "qualified", { tenantId: 1, userId, actor: "user" }, { ...qualified, fireAutomations: false } as never),
        (tx) => tx.task.updateMany({ where: { leadId: l.id }, data: { description: "közben" } }));
      expect(r).not.toHaveProperty("error");
    });

    it("so does a logged call", async () => {
      const { l } = await saidNoUnread("holtponthivas");
      await task(l.id, { setMembership: [] });
      await whileLocked(l.id, () => call(l.id, "wants_offer"), (tx) => tx.task.updateMany({ where: { leadId: l.id }, data: { description: "közben" } }));
      expect((await db.lead.findUniqueOrThrow({ where: { id: l.id } })).status).toBe("qualified");
    });

    it("no: closed from the stage it was in, as not needed; a newer hot reply frees a held lead with its work", async () => {
      const a = await saidNoUnread("nemlead");
      await move(a.l.id, "qualified", qualified);
      await sync("nemlead", "not_interested", false, a.thread);
      expect(await act.dismissReply(a.l.id)).toEqual({ success: true });
      expect(await db.lead.findUnique({ where: { id: a.l.id } })).toMatchObject({ outcome: "lost", lostReason: "no_need" });
      expect(await db.leadStatusHistory.findFirst({ where: { leadId: a.l.id, event: "reply_dismissed" } })).toMatchObject({ fromStatus: "qualified", toStatus: "qualified" });

      const b = await saidNoUnread("megis");
      await move(b.l.id, "qualified", qualified);
      const before = await work(b.l.id);
      await sync("megis", "not_interested", false, b.thread);
      expect(await waits(b.l.id)).toBe(true);
      await sync("megis", "hot_lead", true, [...b.thread, now("hot_lead")]);
      expect([await waits(b.l.id), await work(b.l.id)]).toEqual([false, before]);
    });

    it("closed and reopened by a person while it was held: that is an answer too", async () => {
      const { l, thread } = await saidNoUnread("kezzel");
      await call(l.id, "wants_offer");
      await sync("kezzel", "not_interested", false, thread);
      expect(await waits(l.id)).toBe(true);
      await byHand(l.id, "lost");
      await byHand(l.id, "new");
      await sync("kezzel", "not_interested", false, thread);
      expect(await waits(l.id)).toBe(false);
    });

    it("a good campaign reply logged on the company does not answer the no", async () => {
      const { l, thread } = await saidNoUnread("kampany");
      await call(l.id, "wants_offer");
      await sync("kampany", "not_interested", false, thread);
      expect(await sweep.startHeldReply(1, l.id, { userId, keepNo: true })).toBeNull();
      expect(await waits(l.id)).toBe(true);
    });

    it("a lead that never got its first call gets it with the yes", async () => {
      const l = await tracked("elsohivas");
      const first = [now("question")];
      await sync("elsohivas", "question", false, first);
      await audited("lead", l.id);
      await sync("elsohivas", "not_interested", false, [...first, now("not_interested", 1000)]);
      expect(await waits(l.id)).toBe(true);
      expect(await act.confirmReply(l.id)).toEqual({ success: true });
      expect([await waits(l.id), ...(await state(l.id))]).toEqual([false, "open", 1]);
      await db.auditLog.deleteMany({ where: { actorUserId: "00000000-0000-4000-8000-000000000001" } });
    });

    it("a form lead is ours to look at, whichever came first", async () => {
      for (const [i, createdAt] of [new Date(), new Date(Date.now() - 5 * DAY)].entries()) {
        for (const top of [[], ["question"]]) {
          const email = `urlap${i}${top.length}@pelda.example.test`;
          const { contact, lead } = await withPerson({ sourceApp: "landing", source: "landing", customFields: {}, createdAt });
          await db.contact.update({ where: { id: contact.id }, data: { email } });
          const messages = [{ intent: "not_interested", ts: yesterday.toISOString() }, ...top.map((x) => now(x))];
          await syncAll({ key: `urlap${i}${top.length}`, intent: messages.at(-1)!.intent, email, messages });
          expect([i, top, (await state(lead.id))[0], await waits(lead.id), await callable(lead.id)]).toEqual([i, top, "open", true, []]);
        }
      }
    });

    it("a leads-by-stage campaign does not list its company while it is held", async () => {
      const { dailyList } = await import("@/lib/campaigns/service");
      const { company, person, contact, lead } = await withPerson({ threadKey: "app~explee~idem~explee~5~napilista", customFields: { explee: { intent: "hot_lead", hot: true } } });
      await db.contact.update({ where: { id: contact.id }, data: { phone: "+36 1 000 0000" } });
      const c = await db.campaign.create({
        data: {
          tenantId: 1, name: `${MARK} kampány`, slug: `it-reply-check-daily-${Date.now()}`, status: "running", kind: "sequence",
          audience: { source: "leads_by_stage", stages: ["new"] }, steps: { create: [{ tenantId: 1, position: 1, channel: "call" }] },
        },
      });
      await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId: company.id, personId: person.id, state: "queued" } });
      const listed = async () => { const r = await dailyList(1, c.slug); return "items" in r ? r.items!.length : -1; };
      await history(lead.id, "call_logged", "new", new Date());
      const before = await listed();
      await sync("napilista", "not_interested", false, [now("not_interested")]);
      expect([before, await listed()]).toEqual([1, 0]);
    });

    it("a person starts on it at the very moment the sync reads the no: their move and the hold both stand", async () => {
      for (let i = 0; i < 8; i++) {
        const { l, thread } = await saidNoUnread(`verseny${i}`);
        const { changeLeadStatus } = await import("@/lib/leads/service");
        const [moved] = await Promise.all([
          changeLeadStatus(l.id, "qualified", { tenantId: 1, userId, actor: "user" }, { ...qualified, fireAutomations: false } as never),
          sync(`verseny${i}`, "not_interested", false, thread),
        ]);
        expect(moved).not.toHaveProperty("error");
        expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "open", status: "qualified" });
        expect(await waits(l.id)).toBe(true);
      }
    });

    it("a hold saved while an app's own fields wait to be written is kept", async () => {
      const { PATCH } = await import("@/app/api/leads/[id]/route");
      const { l } = await saidNoUnread("mezokozben");
      await whileLocked(l.id,
        () => PATCH(new Request("http://x.test", { method: "PATCH", body: JSON.stringify({ custom_fields: { proba: 1 } }) }), { params: Promise.resolve({ id: String(l.id) }) }),
        (tx) => tx.lead.update({ where: { id: l.id }, data: { customFields: { explee: { intent: "not_interested", saidNo: true, askNo: { key: "explee:x", after: 1e9 } } } } }));
      expect((await db.lead.findUnique({ where: { id: l.id } }))!.customFields).toMatchObject({ proba: 1 });
      expect(await waits(l.id)).toBe(true);
    });

    it("a run that could not save the mails does not ask about the same no again after the answer", async () => {
      const { l, thread } = await saidNoUnread("mentesnelkul");
      await call(l.id, "wants_offer");
      await sync("mentesnelkul", "not_interested", false, thread);
      await db.interaction.deleteMany({ where: { leadId: l.id, callId: { startsWith: "explee:" } } });
      expect(await act.confirmReply(l.id)).toEqual({ success: true });
      await sync("mentesnelkul", "not_interested", false, thread);
      expect(await waits(l.id)).toBe(false);
    });

    it("an app that writes its own fields at the same moment loses neither its write nor the hold", async () => {
      const { PATCH } = await import("@/app/api/leads/[id]/route");
      for (let i = 0; i < 8; i++) {
        const { l, thread } = await saidNoUnread(`mezok${i}`);
        await history(l.id, "call_logged", "new", new Date());
        const [r] = await Promise.all([
          PATCH(new Request("http://x.test", { method: "PATCH", body: JSON.stringify({ custom_fields: { proba: i } }) }), { params: Promise.resolve({ id: String(l.id) }) }),
          sync(`mezok${i}`, "not_interested", false, thread),
        ]);
        expect(r.status).toBe(200);
        expect((await db.lead.findUnique({ where: { id: l.id } }))!.customFields).toMatchObject({ proba: i });
        expect(await waits(l.id)).toBe(true);
      }
    });

  });

  describe("a contact we do not have yet", () => {
    const fresh = (key: string, over: Partial<Thread> = {}): Thread =>
      ({ key, intent: "not_interested", email: `${key}@pelda.example.test`, company: `${MARK} ${key} Kft.`, messages: [{ ...now("not_interested"), ts: yesterday.toISOString() }], ...over });
    const leadsOf = (key: string) => db.lead.findMany({ where: { tenantId: 1, OR: [{ company: { name: `${MARK} ${key} Kft.` } }, { contact: { email: `${key}@pelda.example.test` } }] }, select: { id: true, outcome: true, lostReason: true } });

    it("a no as the first reply: one closed lead, no hold, and nothing new however often a full sync runs", async () => {
      expect(await syncAll(fresh("ujnem"))).toMatchObject({ created: 1, held: 0, errors: 0 });
      const once = await leadsOf("ujnem");
      expect(once).toEqual([{ id: expect.any(Number), outcome: "lost", lostReason: "no_need" }]);
      for (let run = 0; run < 2; run++) expect(await syncAll(fresh("ujnem"))).toMatchObject({ created: 0, held: 0, errors: 0 });
      expect(await leadsOf("ujnem")).toEqual(once);
      expect([await waits(once[0].id), await openTasks(once[0].id)]).toEqual([false, []]);
      // Nor does another no on it: it is closed already.
      expect(await syncAll(fresh("ujnem", { messages: [...fresh("ujnem").messages!, now("not_interested")] }))).toMatchObject({ created: 0, held: 0, errors: 0 });
      expect(await leadsOf("ujnem")).toEqual(once);
    });

    it("an unsubscribe as the first reply: closed and suppressed", async () => {
      await syncAll(fresh("ujleirat", { intent: "unsubscribe", messages: [now("unsubscribe")] }));
      expect(await leadsOf("ujleirat")).toMatchObject([{ outcome: "lost" }]);
      expect(await db.suppression.deleteMany({ where: { tenantId: 1, email: "ujleirat@pelda.example.test" } })).toEqual({ count: 1 });
    });

    it("a first no under a later question waits for the check and shows the no", async () => {
      await syncAll(fresh("ujkerdes", { intent: "question", messages: [{ ...now("not_interested"), body_text: "Nem kérjük." }, now("question", 1000)] }));
      const [l] = await leadsOf("ujkerdes");
      expect([l.outcome, await waits(l.id)]).toEqual(["open", true]);
      expect((await getToday(userId, new Date(), true)).checks.find((c) => c.id === l.id)).toMatchObject({ text: "Nem kérjük.", saidNo: true });
    });

    it("an open lead with their address is held instead, also when a newer one or the thread's own is closed", async () => {
      for (const [key, on] of [["nyitott1", "contact"], ["nyitott2", "person"], ["nyitott3", "contact"]] as const) {
        const address = `${key}@pelda.example.test`;
        const { contact, person, lead } = await withPerson({ sourceApp: "landing", source: "landing", customFields: {} });
        if (on === "contact") await db.contact.update({ where: { id: contact.id }, data: { email: address } });
        else await db.person.update({ where: { id: person.id }, data: { email: address } });
        await reply("not_interested", { contactId: contact.id, status: "lost", outcome: "lost", createdAt: new Date(), ...(key === "nyitott3" ? { threadKey: `app~explee~idem~explee~5~${key}` } : {}) });
        const count = await db.lead.count({ where: { tenantId: 1 } });
        expect(await syncAll(fresh(key))).toMatchObject({ created: 0, held: 1, errors: 0 });
        expect([key, await waits(lead.id), await callable(lead.id), (await state(lead.id))[0]]).toEqual([key, true, [], "open"]);
        expect(await db.lead.count({ where: { tenantId: 1 } })).toBe(count);
      }
    });

    /** Another lead of the same person, from the landing page: an address, and an open call when it is on the list. */
    const other = async (email: string, over: object = {}, call = true) => {
      const { contact, lead } = await withPerson({ sourceApp: "landing", source: "landing", status: "contacting", customFields: {}, ...over });
      await db.contact.update({ where: { id: contact.id }, data: { email } });
      await db.leadStatusHistory.create({ data: { tenantId: 1, leadId: lead.id, toStatus: "new", event: "lead_created" } });
      if (call) await db.task.create({ data: { tenantId: 1, leadId: lead.id, assignedToId: userId, title: `${MARK} hívás`, type: "call", status: "created", dueDate: new Date() } });
      return lead.id;
    };
    const mail = (key: string) => `${key}@pelda.example.test`;
    const calls = async (id: number) => (await openTasks(id)).filter((t) => t.type === "call").length;
    /** The mails the lead's own page lists, and the API with them. */
    const shown = async (id: number) => {
      const page = await (await import("@/app/(app)/leads/[id]/page")).default({ params: Promise.resolve({ id: String(id) }) } as never);
      const find = (n: unknown): { notes: string | null }[] | null => {
        if (Array.isArray(n)) { for (const x of n) { const hit = find(x); if (hit) return hit; } return null; }
        const props = (n as { props?: { interactions?: { notes: string | null }[]; children?: unknown } } | null)?.props;
        return props ? props.interactions ?? find(props.children) : null;
      };
      const listed = find(page)!.map((i) => i.notes);
      const { GET } = await import("@/app/api/leads/[id]/route");
      const api = await (await GET(new Request("http://localhost"), { params: Promise.resolve({ id: String(id) }) })).json() as { lead: { interactions: { notes: string | null }[] } };
      for (const text of ["Most sem kérjük.", "Mégis érdekel."]) expect(api.lead.interactions.filter((i) => i.notes?.includes(text)).length).toBe(listed.filter((n) => n?.includes(text)).length);
      return listed;
    };
    const hotThread = (t: Thread, at = 1000): Thread => ({ ...t, intent: "hot_lead", onHotList: true, messages: [...t.messages!, { ...now("hot_lead", at), body_text: "Mégis érdekel." }] });

    it.each(["closed by the sync", "became a deal", "closed by a person"])("own lead %s: a new no holds every open lead with the address, a newer hot reply frees them all, with the mail and one call each", async (own) => {
      const key = `mind${own.replace(/[^a-z]/g, "")}`;
      const thread = fresh(key);
      await syncAll(thread);
      const [mine] = await leadsOf(key);
      await db.lead.update({ where: { id: mine.id }, data: { assignedToId: userId } });
      if (own === "became a deal") await db.lead.update({ where: { id: mine.id }, data: { status: "won", outcome: "won", customFields: { explee: { intent: "question", saidNo: false } } } });
      if (own === "closed by a person") { await byHand(mine.id, "new"); await byHand(mine.id, "lost"); }
      const ids = [await other(mail(key)), await other(mail(key), {}, false), await other(mail(key), { status: "new", nextDue: new Date() })];
      const closed = await other(mail(key), { status: "lost", outcome: "lost" }, false);
      const mails = await db.interaction.count({ where: { tenantId: 1 } });

      const no: Thread = { ...thread, messages: [...thread.messages!, { ...now("not_interested"), body_text: "Most sem kérjük." }] };
      expect(await syncAll(no)).toMatchObject({ created: 0, held: 3, errors: 0 });
      for (const id of ids) {
        expect([await waits(id), await callable(id)]).toEqual([true, []]);
        expect((await getToday(userId, new Date(), true)).checks.find((c) => c.id === id)).toMatchObject({ text: "Most sem kérjük.", saidNo: true });
      }
      expect(await syncAll(no)).toMatchObject({ held: 0, errors: 0 });

      for (let run = 0; run < 2; run++) expect(await syncAll(hotThread(no))).toMatchObject({ created: 0, held: 0, errors: 0 });
      const after = [];
      for (const id of ids) after.push([await waits(id), await calls(id), (await shown(id)).filter((x) => x?.includes("Mégis érdekel.")).length]);
      expect(after).toEqual([[false, 1, 1], [false, 0, 1], [false, 1, 1]]); // as it was before the no
      expect(await db.interaction.count({ where: { tenantId: 1 } })).toBe(mails + 2);
      // Closed ones stay closed: the open leads take the reply.
      for (const id of [mine.id, closed]) expect([(await state(id))[0] === "open", await calls(id)]).toEqual([false, 0]);
    });

    it("no open lead left: the hot reply opens the sync's own close again, not one a person closed", async () => {
      const thread = fresh("nincsnyitott");
      await syncAll(thread);
      const [mine] = await leadsOf("nincsnyitott");
      await db.lead.update({ where: { id: mine.id }, data: { assignedToId: userId } });
      const id = await other(mail("nincsnyitott"));
      const no: Thread = { ...thread, messages: [...thread.messages!, now("not_interested")] };
      await syncAll(no);
      expect(await act.dismissReply(id)).toEqual({ success: true });
      await syncAll(hotThread(no));
      expect([(await state(id))[0], await calls(id)]).toEqual(["lost", 0]);
      expect([(await state(mine.id))[0], await calls(mine.id)]).toEqual(["open", 1]);
    });

    it("what the other leads know of their own stays, and nothing of this thread's lead lands on them", async () => {
      const thread = fresh("sajatadat");
      await syncAll(thread);
      const none = await other(mail("sajatadat"), { customFields: undefined });
      const own = await other(mail("sajatadat"), { customFields: { utm_source: "x", explee: { personId: "masik", campaignId: 6, intent: "question" } } });
      await syncAll({ ...thread, messages: [...thread.messages!, now("not_interested")] });
      const cf = async (id: number) => (await db.lead.findUniqueOrThrow({ where: { id } })).customFields as Record<string, object>;
      expect(Object.keys(await cf(none))).toEqual(["explee"]);
      expect(await cf(none)).not.toHaveProperty("explee.personId");
      expect(await cf(own)).toMatchObject({ utm_source: "x", explee: { personId: "masik", campaignId: 6, intent: "question", saidNo: true } });
    });

    it("a reply that waited unstarted gets its first call from the hot reply, once", async () => {
      const thread = fresh("elsohivas");
      await syncAll(thread);
      const { contact, lead } = await withPerson();
      await db.contact.update({ where: { id: contact.id }, data: { email: mail("elsohivas") } });
      const no: Thread = { ...thread, messages: [...thread.messages!, now("not_interested")] };
      await syncAll(no);
      for (let run = 0; run < 2; run++) await syncAll(hotThread(no));
      expect([await waits(lead.id), await calls(lead.id)]).toEqual([false, 1]);
    });

    it("each lead is judged by its own newest word, and a person's answer stands", async () => {
      const thread = fresh("sajatszo");
      await syncAll(thread);
      const newer = await other(mail("sajatszo"), { customFields: { explee: { intent: "hot_lead", hot: true, saidNo: false, hotAt: Date.now() + DAY } } });
      const answered = await other(mail("sajatszo"));
      const no: Thread = { ...thread, messages: [...thread.messages!, now("not_interested")] };
      expect(await syncAll(no)).toMatchObject({ held: 1, errors: 0 });
      expect([await waits(newer), await waits(answered)]).toEqual([false, true]);
      expect(await act.confirmReply(answered)).toEqual({ success: true });
      expect(await syncAll(no)).toMatchObject({ held: 0, errors: 0 });
      // The mails were lost before they were saved: the same no comes again as news.
      await db.interaction.deleteMany({ where: { callId: { startsWith: "explee:sajatszo-" } } });
      expect(await syncAll(no)).toMatchObject({ held: 0, errors: 0 });
      expect([await waits(newer), await waits(answered)]).toEqual([false, false]);
    });

    it("a hot reply older than the no frees nothing", async () => {
      const thread = fresh("regiforro");
      await syncAll(thread);
      const id = await other(mail("regiforro"));
      const no: Thread = { ...thread, messages: [...thread.messages!, now("not_interested")] };
      await syncAll(no);
      await syncAll({ ...hotThread(no, -DAY), intent: "question" });
      expect(await waits(id)).toBe(true);
      const later = await other(mail("regiforro")); // opened after the no: neither word is news to it
      const old = hotThread(no, -DAY);
      await syncAll({ ...old, intent: "question", messages: [...old.messages!, { ...now("hot_lead", -DAY + 1000) }] });
      expect((await db.lead.findUniqueOrThrow({ where: { id: later } })).customFields).toEqual({});
    });

    it("a thread without an address uses the one we have for them", async () => {
      const key = "cimtelen";
      await syncAll(fresh(key));
      const id = await other(mail(key));
      expect(await syncAll({ ...fresh(key), email: undefined, messages: [...fresh(key).messages!, now("not_interested")] })).toMatchObject({ created: 0, held: 1, errors: 0 });
      expect(await waits(id)).toBe(true);
    });

    it("a hot reply under an auto-reply frees them too", async () => {
      const thread = fresh("alatta");
      await syncAll(thread);
      const id = await other(mail("alatta"));
      const no: Thread = { ...thread, messages: [...thread.messages!, now("not_interested")] };
      await syncAll(no);
      const hot = hotThread(no);
      await syncAll({ ...hot, intent: "auto_reply", onHotList: false, messages: [...hot.messages!, now("auto_reply", 2000)] });
      expect(await waits(id)).toBe(false);
      expect((await db.lead.findUniqueOrThrow({ where: { id } })).customFields).toMatchObject({ explee: { hot: true, whyHot: "Mégis érdekel." } }); // Ma shows it as the reason to call
    });

    it.each([
      ["two addresses in one field", (m: string) => `iroda@masik.example.test; ${m}`], ["spaces", (m: string) => `  ${m} `], ["capitals", (m: string) => m.toUpperCase()],
      ["a tag", (m: string) => m.replace("@", "+ajanlat@")], ["a name around it", (m: string) => `Teszt Elek <${m}>`],
    ])("the address is recognised with %s", async (what, write) => {
      const key = `cim${what.replace(/[^a-z]/g, "")}`;
      const id = await other(write(mail(key)));
      const near = await other(`x${mail(key)}`);
      expect(await syncAll(fresh(key))).toMatchObject({ created: 0, held: 1, errors: 0 });
      expect([await waits(id), await waits(near)]).toEqual([true, false]);
    });

    it("a tag or dots on their side, on Gmail too; another tenant's lead is not touched", async () => {
      const id = await other("tesztelek@gmail.com");
      const longName = await other("teszt.elek@googlemail.com");
      const theirs = await other("teszt.elek@gmail.com");
      await db.lead.update({ where: { id: theirs }, data: { tenantId: tenant2 } });
      expect(await syncAll({ ...fresh("gmailes"), email: "Teszt.Elek+hirlevel@googlemail.com" })).toMatchObject({ created: 0, held: 2, errors: 0 });
      expect([await waits(id) && await waits(longName), (await db.lead.findUniqueOrThrow({ where: { id: theirs } })).customFields]).toEqual([true, {}]);
    });

    it("a no we already saw on their closed lead does not hold a lead opened with that address since", async () => {
      for (const key of ["regi1", "regi2"]) {
        const thread = fresh(key);
        await syncAll(thread);
        const [closed] = await leadsOf(key);
        if (key === "regi2") await db.lead.update({ where: { id: closed.id }, data: { threadKey: null } }); // matched by address only
        const { contact, lead } = await withPerson({ sourceApp: "landing", source: "landing", customFields: { explee: { intent: "question", saidNo: false } } });
        await db.contact.update({ where: { id: contact.id }, data: { email: `${key}@pelda.example.test` } });
        expect(await syncAll(thread)).toMatchObject({ created: 0, held: 0, errors: 0 });
        expect([key, await waits(lead.id), (await state(closed.id))[0]]).toEqual([key, false, "lost"]);
        // Their own closed lead takes the old thread, so nothing of it lands on the open one.
        expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).customFields).toEqual({ explee: { intent: "question", saidNo: false } });
        // A new one does.
        thread.messages = [...thread.messages!, now("not_interested")];
        expect(await syncAll(thread)).toMatchObject({ created: 0, held: 1, errors: 0 });
        expect([key, await waits(lead.id)]).toEqual([key, true]);
      }
    });
  });

  it("an unsubscribe in a thread without an address suppresses our contact's own", async () => {
    const { contact } = await withPerson({ threadKey: "app~explee~idem~explee~5~cimnelkul" });
    const address = "cimnelkul@pelda.example.test";
    await db.contact.update({ where: { id: contact.id }, data: { email: address } });
    await syncAll({ key: "cimnelkul", intent: "unsubscribe", messages: [now("unsubscribe")] });
    expect(await db.suppression.deleteMany({ where: { tenantId: 1, email: address } })).toEqual({ count: 1 });
  });

  it("a lead the sync made and did not get to close: it is one we have, so the next run holds it", async () => {
    const l = await tracked("rc15", { createdAt: new Date() });
    await sync("rc15", "not_interested", false, [{ intent: "not_interested", ts: yesterday.toISOString() }]);
    expect(await state(l.id)).toEqual(["open", 0]);
  });

  it("a no that Explee marks only after it was saved still holds the lead, one a person reopened since too", async () => {
    for (const onTop of [[], ["question"], ["auto_reply"]]) {
      for (const reopened of [false, true]) {
        const key = `kesoi${onTop.join("")}${reopened}`;
        const l = await tracked(key);
        const [hot, no] = [now("hot_lead"), now("not_interested", 1)];
        await sync(key, "question", true, [hot, { ...no, intent: null }]);
        expect(await state(l.id)).toEqual(["open", 1]);
        if (reopened) { await new Promise((r) => setTimeout(r, 5)); await byHand(l.id, "lost"); await byHand(l.id, "new"); }
        const thread = [hot, no, ...onTop.map((x) => now(x, 2))];
        for (let run = 0; run < 2; run++) await sync(key, thread.at(-1)!.intent, false, thread);
        expect([key, ...(await state(l.id)), await waits(l.id)]).toEqual([key, "open", 1, true]);
        if (!reopened) {
          await byHand(l.id, "lost");
          await byHand(l.id, "new");
          await sync(key, thread.at(-1)!.intent, false, thread);
          expect([key, ...(await state(l.id)), await waits(l.id)]).toEqual([key, "open", 1, false]);
        }
      }
    }
  });

  it("a lead the sync closed on a no opens again on a newer hot reply, with exactly one call, however often it runs", async () => {
    for (const [key, no] of [["rc7", "not_interested"], ["rc8", "unsubscribe"]]) {
      const l = await closedBefore(key, wrote(no));
      expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost", lostReason: "no_need" });

      // A neutral mail on top must not hide it.
      const thread = [...wrote(no), ...["hot_lead", "question"].map((intent, i) => ({ intent, ts: new Date(Date.now() + i).toISOString() }))];
      expect((await Promise.all([sync(key, "question", false, thread), sync(key, "question", false, thread)])).map((r) => "errors" in r && r.errors)).toEqual([0, 0]);
      await sync(key, "question", true, thread);
      expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ status: "new", outcome: "open", lostReason: null });
      expect(await openTasks(l.id)).toHaveLength(1);
      expect(await db.leadStatusHistory.count({ where: { leadId: l.id, event: "inbound_received" } })).toBe(1);

      // A person closes it: the same thread does not open it again.
      const { changeLeadStatus } = await import("@/lib/leads/service");
      await changeLeadStatus(l.id, "lost", { tenantId: 1, userId, actor: "user" }, { event: "lead_lost", lostReason: "price", fireAutomations: false });
      await sync(key, "hot_lead", true, thread);
      expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost", lostReason: "price" });
    }
  });

  it("a full sync over old threads opens no lead that said no", async () => {
    const undated = [{ intent: "hot_lead", ts: null }, { intent: "not_interested", ts: null }];
    const threads: [string | null, boolean, { intent: string | null; ts: string | null }[]][] = [
      ["not_interested", false, wrote("not_interested")],
      ["not_interested", true, wrote("hot_lead", "not_interested")],
      ["question", false, wrote("hot_lead", "not_interested", "question")],
      ["question", true, wrote("hot_lead", "unsubscribe", "question")],
      ["auto_reply", true, wrote("hot_lead", "not_interested", "auto_reply")],
      ["question", true, wrote("hot_lead", null, "question")], // Explee did not mark the no itself
      [null, true, wrote("not_interested")],
      [null, true, []],
      ["hot_lead", true, wrote("hot_lead", "not_interested")], // an out of date latest word
      ["hot_lead", true, wrote("hot_lead", "not_interested").reverse()], // newest first
      ["question", true, undated],
      ["hot_lead", true, undated],
    ];
    const { changeLeadStatus } = await import("@/lib/leads/service");
    // As live has them: closed by the sync, with the no stored the old way or the new way.
    for (const stored of [{ intent: "not_interested" }, { intent: "question", saidNo: true, hot: false }]) {
      for (const [i, [latest, onHotList, messages]] of threads.entries()) {
        const key = `old${i}${"saidNo" in stored ? "b" : "a"}`;
        const l = await tracked(key, { customFields: { explee: { ...stored, syncedAt: yesterday.toISOString() } } });
        await changeLeadStatus(l.id, "lost", { tenantId: 1, userId: null, actor: "agent", actorAgentId: "explee" }, { event: "lead_lost", lostReason: "no_need", fireAutomations: false });
        for (let run = 0; run < 2; run++) expect(await sync(key, latest, onHotList, messages)).toMatchObject({ errors: 0 });
        expect([key, (await db.lead.findUnique({ where: { id: l.id } }))!.outcome, (await openTasks(l.id)).length]).toEqual([key, "lost", 0]);
      }
    }
  });

  it("a full sync opens no 'Nem lead' on a hot reply that was already there at the last sync", async () => {
    const l = await tracked("rc12", { customFields: { explee: { intent: "question", syncedAt: yesterday.toISOString() } } });
    const old = wrote("hot_lead", "question");
    await seen(l.id, "rc12", old);
    await act.dismissReply(l.id);
    await sync("rc12", "question", true, old);
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost" });
    await sync("rc12", "question", true, [...old, { intent: "hot_lead", ts: new Date().toISOString() }]);
    expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "open" });
  });

  it("a lead the sync closed stays closed when a person changed it since, or when it became a deal", async () => {
    const [changed, converted, byApi] = [await closedBefore("rc9", wrote("not_interested")), await closedBefore("rc10", wrote("not_interested")), await tracked("rc11")];
    const log = await db.auditLog.create({ data: { tenantId: 1, actorUserId: "00000000-0000-4000-8000-000000000001", action: "update", entityType: "lead", entityId: changed.id, changes: {} } });
    const company = await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.` } });
    const deal = await db.deal.create({ data: { tenantId: 1, companyId: company.id, title: MARK } });
    await db.lead.update({ where: { id: converted.id }, data: { convertedDealId: deal.id } });
    const { changeLeadStatus } = await import("@/lib/leads/service");
    await changeLeadStatus(byApi.id, "lost", { tenantId: 1, userId: null, actor: "agent", actorAgentId: "other-app" }, { event: "lead_lost", lostReason: "no_need", fireAutomations: false });
    for (const key of ["rc9", "rc10", "rc11"]) await sync(key, "hot_lead", true, wrote("not_interested", "hot_lead"));
    for (const l of [changed, converted, byApi]) {
      expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost" });
      expect(await openTasks(l.id)).toEqual([]);
    }
    await db.auditLog.delete({ where: { id: log.id } });
  });

  it("a hot reply leaves alone a lead closed for another reason, a no, and a converted lead", async () => {
    const { changeLeadStatus } = await import("@/lib/leads/service");
    const other = await tracked("rc2");
    await changeLeadStatus(other.id, "lost", { tenantId: 1, userId, actor: "user" }, { event: "lead_lost", lostReason: "unqualified", fireAutomations: false });
    await sync("rc2", "hot_lead");
    const no = await tracked("rc3");
    await act.dismissReply(no.id);
    await sync("rc3", "not_interested", true);
    const converted = await tracked("rc4");
    await act.dismissReply(converted.id);
    const company = await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.` } });
    const deal = await db.deal.create({ data: { tenantId: 1, companyId: company.id, title: MARK } });
    await db.lead.update({ where: { id: converted.id }, data: { convertedDealId: deal.id } });
    await sync("rc4", "hot_lead");
    for (const l of [other, no, converted]) {
      expect(await db.lead.findUnique({ where: { id: l.id } })).toMatchObject({ outcome: "lost", status: "lost" });
      expect(await openTasks(l.id)).toEqual([]);
    }
  });

  it("a waiting reply that turns hot starts by itself, in the sync's name", async () => {
    const l = await reply("email_changed", unassigned);
    expect(await sweep.startHeldReply(1, l.id, { userId: null, agentId: "explee" })).toHaveProperty("due");
    expect(await db.leadStatusHistory.findFirst({ where: { leadId: l.id } })).toMatchObject({ event: "reply_confirmed", actorUserId: null, actorAgentId: "explee" });
    expect(await openTasks(l.id)).toHaveLength(1);
  });
});
