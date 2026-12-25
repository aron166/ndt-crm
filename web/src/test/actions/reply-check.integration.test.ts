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
vi.mock("@/lib/actor", () => ({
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
    const leads = { lead: { subject: { startsWith: MARK } } };
    await db.task.deleteMany({ where: leads });
    await db.interaction.deleteMany({ where: leads });
    await db.lead.deleteMany({ where: { subject: { startsWith: MARK } } });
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
  /** A reply as it came in: nothing but the lead. */
  const reply = (intent: string | null, over: object = {}) => db.lead.create({
    data: {
      tenantId: 1, assignedToId: userId, subject: `${MARK} ${intent}`, status: "new", source: "explee", sourceApp: "explee",
      customFields: { explee: { intent } }, createdAt: new Date(Date.now() - 5 * DAY), ...over,
    },
  });
  /** With a far date: another suite counts the unassigned leads that have none. */
  const unassigned = { assignedToId: null, nextDue: new Date(Date.now() + 30 * DAY) };
  /** One from before this check existed: call task, due date, and the morning sweep already ran on it. */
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
    // A no outlives what they said before it, and a neutral mail after it; "elsewhere" = another lead of theirs got the call.
    const wasHot = { intent: "question", hot: true, whyHot: "Érdekel" };
    expect(await waits((await reply("question", { customFields: { explee: wasHot } })).id)).toBe(false);
    expect(await waits((await reply("question", { customFields: { explee: { ...wasHot, saidNo: true } } })).id)).toBe(true);
    expect(await waits((await reply("question", { customFields: { explee: { ...wasHot, elsewhere: true } } })).id)).toBe(true);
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

    const held = await (await import("@/lib/leads/do-not-call")).doNotCallIds(1);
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
    await db.membership.create({ data: { tenantId: tenant2, userId } });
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
    await expect(call({ tenantId: tenant2 })).rejects.toThrow(); // another business cannot write on this lead at all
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

  it("a stage move or a logged call waits for the lead before it touches the tasks: no deadlock with an app that writes the lead", async () => {
    const { changeLeadStatus, logLeadCallOutcome } = await import("@/lib/leads/service");
    const by = { tenantId: 1, userId, actor: "user" as const };
    for (const act of [
      (id: number) => changeLeadStatus(id, "contacting", by, { event: "call_logged", nextAction: "Hívás", nextDue: new Date(), fireAutomations: false }),
      (id: number) => logLeadCallOutcome(id, { outcome: "wants_offer", note: "Kér ajánlatot" }, by),
    ]) {
      const l = await reply("email_changed");
      await db.task.create({ data: { tenantId: 1, leadId: l.id, title: `${MARK} hívás`, type: "call", status: "created", dueDate: new Date() } });
      let running!: Promise<object>;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${l.id} FOR UPDATE`;
        running = act(l.id);
        await new Promise((r) => setTimeout(r, 500));
        await tx.task.updateMany({ where: { leadId: l.id }, data: { description: "közben" } });
      });
      expect(await running).toMatchObject({ success: true });
    }
  });

  it("a waiting reply an agent starts carries the agent's name", async () => {
    const l = await reply("email_changed", unassigned);
    expect(await sweep.startHeldReply(1, l.id, { userId: null, agentId: "corvid" })).toHaveProperty("due");
    expect(await db.leadStatusHistory.findFirst({ where: { leadId: l.id } })).toMatchObject({ event: "reply_confirmed", actorUserId: null, actorAgentId: "corvid" });
    expect(await openTasks(l.id)).toHaveLength(1);
  });
});
