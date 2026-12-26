// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** One tap on Régi ügyfelek against a real local database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Hívás";
const SLUG = "it-hivas";
const DAY = 86_400_000;

const { getActor, reportError, audit } = vi.hoisted(() => ({ getActor: vi.fn(), reportError: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/report-error", async (orig) => ({ ...(await orig<object>()), reportError }));
vi.mock("@/lib/audit", () => ({ audit }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<typeof import("@/lib/actor")>()),
  userLeadCtx: async (tenantId: number) => {
    const { userId } = await getActor();
    return userId == null ? { error: "NOT_A_CRM_USER" } : { tenantId, userId, actor: "user" as const };
  },
  getActor,
}));

describe.skipIf(!enabled)("logPastCall (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logPastCall: (typeof import("@/app/actions/past-calls"))["logPastCall"];
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let getPastCustomers: (typeof import("@/app/(app)/companies/past/queries"))["getPastCustomers"];
  let getWeeklyReport: (typeof import("@/lib/reports/weekly"))["getWeeklyReport"];
  let userId: number;
  let companyId: number;
  let contactId: number;
  let personId: number;

  async function clean() {
    const own = { company: { name: { startsWith: MARK } } };
    await db.task.deleteMany({ where: own });
    await db.interaction.deleteMany({ where: own });
    await db.leadStatusHistory.deleteMany({ where: { lead: own } });
    await db.campaignEvent.deleteMany({ where: { campaign: { slug: SLUG } } });
    await db.campaignMember.deleteMany({ where: { campaign: { slug: SLUG } } });
    await db.campaignStep.deleteMany({ where: { campaign: { slug: SLUG } } });
    await db.campaign.deleteMany({ where: { slug: SLUG } });
    await db.workEvent.deleteMany({ where: { work: own } });
    await db.work.deleteMany({ where: own });
    await db.lead.deleteMany({ where: own });
    await db.invoice.deleteMany({ where: own });
    await db.contact.deleteMany({ where: own });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.suppression.deleteMany({ where: { email: { endsWith: "@it-hivas.test" } } });
    await db.user.deleteMany({ where: { email: "it-hivas@example.test" } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ logPastCall } = await import("@/app/actions/past-calls"));
    ({ getToday } = await import("@/app/(app)/_today/queries"));
    ({ getPastCustomers } = await import("@/app/(app)/companies/past/queries"));
    ({ getWeeklyReport } = await import("@/lib/reports/weekly"));
  });
  beforeEach(async () => {
    reportError.mockClear();
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: "it-hivas@example.test", passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: `${MARK} Kft.`, pipelineStatus: "8" } })).id;
    personId = (await db.person.create({ data: { tenantId: 1, firstName: "Anna", lastName: MARK, email: "Anna@it-hivas.test" } })).id;
    contactId = (await db.contact.create({ data: { tenantId: 1, companyId, personId, phone: "+36300000001" } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const calls = () => db.interaction.findMany({ where: { companyId, type: "call" }, orderBy: { id: "asc" }, select: { outcome: true, notes: true, leadId: true, personId: true, userId: true } });
  const status = async () => (await db.company.findUniqueOrThrow({ where: { id: companyId } })).pipelineStatus;

  it("writes nothing without a CRM user", async () => {
    getActor.mockResolvedValue({ userId: null, email: null });
    expect(await logPastCall({ companyId, contactId, outcome: "reached" })).toHaveProperty("error");
    expect(await calls()).toEqual([]);
  });

  it("a wrong number is logged but does not junk a paying customer", async () => {
    expect(await logPastCall({ companyId, contactId, outcome: "bad_number" })).toMatchObject({ success: true, leadId: null });
    expect(await calls()).toEqual([{ outcome: "bad_number", notes: "Rossz szám", leadId: null, personId, userId }]);
    expect(await status()).toBe("8");
  });

  it("'van munka' opens one lead with company, contact and the offer as the next step, and reuses it", async () => {
    const r = await logPastCall({ companyId, contactId, outcome: "work" });
    const leads = await db.lead.findMany({ where: { companyId } });
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ contactId, assignedToId: userId, status: "qualified", outcome: "open", nextAction: "Ajánlat összeállítása és kiküldése" });
    expect(leads[0].nextDue).not.toBeNull();
    expect(r).toMatchObject({ leadId: leads[0].id });
    expect((await calls())[0]).toMatchObject({ outcome: "wants", leadId: leads[0].id });
    expect(await db.task.count({ where: { leadId: leads[0].id, status: "created", assignedToId: userId } })).toBe(1);
    // The person on the contact is linked, not copied.
    expect(await db.person.count({ where: { lastName: MARK } })).toBe(1);

    expect(await logPastCall({ companyId, contactId, outcome: "work" })).toMatchObject({ leadId: leads[0].id });
    expect(await db.lead.count({ where: { companyId } })).toBe(1);
  });

  it("'ne keressük' lists the contact's address, also when it is already listed", async () => {
    for (let i = 0; i < 2; i++) {
      expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, suppressed: true });
    }
    expect(await db.suppression.count({ where: { email: "anna@it-hivas.test", channel: "phone" } })).toBe(1);
    expect(await status()).toBe("4");
  });

  it("'ne keressük' without a usable address says so, and never lists a whole domain", async () => {
    await db.person.update({ where: { id: personId }, data: { email: "@it-hivas.test" } });
    expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, suppressed: false });
    expect(await db.suppression.count({ where: { domain: "it-hivas.test" } })).toBe(0);
    expect((await calls())[0].outcome).toBe("not_interested");
  });

  it("refuses a contact of another company and logs nothing", async () => {
    const other = await db.company.create({ data: { tenantId: 1, name: `${MARK} Másik Kft.` } });
    expect(await logPastCall({ companyId: other.id, contactId, outcome: "work" })).toHaveProperty("error");
    expect(await db.lead.count({ where: { companyId: other.id } })).toBe(0);
  });

  const openLead = (data: { status: string; nextDue?: Date | null; nextAction?: string }) =>
    db.lead.create({ data: { tenantId: 1, companyId, contactId, assignedToId: userId, subject: MARK, ...data } });
  const callTask = (leadId: number | null, dueDate: Date, tags: string[] = []) =>
    db.task.create({ data: { tenantId: 1, companyId, leadId, assignedToId: userId, title: `${MARK} hívás`, type: "call", status: "created", dueDate, setMembership: tags } });
  async function inCampaign() {
    const c = await db.campaign.create({ data: { tenantId: 1, slug: SLUG, name: MARK, status: "running", steps: { create: { tenantId: 1, position: 1, channel: "call", waitDays: 0 } } } });
    await db.campaignMember.create({ data: { tenantId: 1, campaignId: c.id, companyId, personId, state: "queued", stepPosition: 1 } });
  }
  const invoiced = () => db.invoice.create({ data: { tenantId: 1, companyId, companyName: MARK, netAmount: 100, year: 2023 } });
  const listed = async () => (await getPastCustomers(new Date())).some((r) => r.id === companyId);
  const human = (outcome: string, minutes: number, more = {}) =>
    db.interaction.create({ data: { tenantId: 1, companyId, userId, type: "call", outcome, occurredAt: new Date(Date.now() + minutes * 60_000), ...more } });

  it("a job paid in the CRM makes a past client; an open, cancelled or free one does not, and its imported invoice counts once", async () => {
    const lead = await openLead({ status: "won" });
    const job = await db.work.create({ data: { tenantId: 1, leadId: lead.id, companyId, title: MARK, kind: "service", netAmount: 480_000, acceptedAt: new Date(), acceptedVia: "before", nextDue: new Date() } });
    const row = async () => (await getPastCustomers(new Date())).find((r) => r.id === companyId);
    expect(await row()).toBeUndefined();
    const at = new Date("2026-03-02T10:00:00Z");
    await db.work.update({ where: { id: job.id }, data: { invoicedAt: at, invoiceNumber: "IT-HIVAS-1", paidAt: at } }); // paid in advance
    expect(await row()).toBeUndefined();
    await db.work.update({ where: { id: job.id }, data: { doneAt: at, invoicedAt: at, invoiceNumber: "IT-HIVAS-1", paidAt: at, nextDue: null } });
    expect(await row()).toMatchObject({ invoices: 1, lastYear: 2026 });
    await db.invoice.create({ data: { tenantId: 1, companyId, companyName: MARK, netAmount: 480_000, year: 2026, invoiceNumber: "IT-HIVAS-1" } });
    expect(await row()).toMatchObject({ invoices: 1 });
    await db.invoice.deleteMany({ where: { companyId } });
    await db.work.update({ where: { id: job.id }, data: { netAmount: 0 } });
    expect(await row()).toBeUndefined();
  });

  it("a wrong number does not junk a paying customer who is also in a campaign", async () => {
    await inCampaign();
    expect(await logPastCall({ companyId, contactId, outcome: "bad_number" })).toMatchObject({ success: true });
    expect(await calls()).toMatchObject([{ outcome: "bad_number" }]);
    expect(await status()).toBe("8");
  });

  it.each(["new", "contacting", "recall"])("'van munka' on an open lead in %s makes the offer its next step, once", async (from) => {
    const lead = await openLead({ status: from, nextDue: new Date(Date.now() + 40 * DAY), nextAction: "Visszahívás" });
    for (let i = 0; i < 2; i++) expect(await logPastCall({ companyId, contactId, outcome: "work" })).toMatchObject({ leadId: lead.id });
    const after = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after).toMatchObject({ status: "qualified", nextAction: "Ajánlat összeállítása és kiküldése" });
    expect(after.nextDue!.getTime()).toBeLessThan(Date.now() + 6 * DAY);
    expect(await db.task.count({ where: { leadId: lead.id, type: "internal", status: "created" } })).toBe(1);
    expect(await db.leadStatusHistory.findMany({ where: { leadId: lead.id }, select: { fromStatus: true, toStatus: true } })).toEqual([{ fromStatus: from, toStatus: "qualified" }]);
  });

  it("'van munka' from one person opens their own lead and leaves a colleague's alone", async () => {
    const other = await db.person.create({ data: { tenantId: 1, firstName: "Béla", lastName: MARK } });
    const otherContact = await db.contact.create({ data: { tenantId: 1, companyId, personId: other.id } });
    const due = new Date(Date.now() + 2 * DAY);
    const his = await db.lead.create({ data: { tenantId: 1, companyId, contactId: otherContact.id, assignedToId: userId, subject: MARK, status: "contacting", nextAction: "Visszahívás", nextDue: due } });
    const r = await logPastCall({ companyId, contactId, outcome: "work" });
    expect(await db.lead.findUniqueOrThrow({ where: { id: his.id } })).toMatchObject({ status: "contacting", nextAction: "Visszahívás", nextDue: due });
    const own = await db.lead.findFirstOrThrow({ where: { companyId, contactId } });
    expect(r).toMatchObject({ leadId: own.id });
    expect((await calls())[0]).toMatchObject({ outcome: "wants", leadId: own.id });
  });

  it("'van munka' on a lead already further on adds the offer task and leaves its stage and next step", async () => {
    const lead = await openLead({ status: "ordered", nextDue: new Date(Date.now() + 2 * DAY), nextAction: "Helyszíni munka" });
    await logPastCall({ companyId, contactId, outcome: "work" });
    expect(await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ status: "ordered", nextAction: "Helyszíni munka" });
    expect(await db.task.count({ where: { leadId: lead.id, type: "internal", status: "created" } })).toBe(1);
  });

  it("'ne keressük' closes the open lead with that reason, cancels its calls, and the company stays off the list", async () => {
    await invoiced();
    await db.person.update({ where: { id: personId }, data: { email: null } }); // else the suppressed address alone hides it
    const lead = await openLead({ status: "contacting", nextDue: new Date(Date.now() - DAY) });
    const [own, loose] = [await callTask(lead.id, new Date()), await callTask(null, new Date())];
    expect(await listed()).toBe(true);
    await logPastCall({ companyId, contactId, outcome: "do_not_call" });
    const after = await db.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(after).toMatchObject({ status: "lost", outcome: "lost" });
    expect(after.lostNote).toContain("Ne keressük");
    const today = await getToday(userId, new Date());
    expect(today.leads.map((l) => l.id)).not.toContain(lead.id);
    expect(today.callbacks.map((c) => c.taskId)).not.toEqual(expect.arrayContaining([own.id]));
    expect(today.callbacks.map((c) => c.taskId)).not.toEqual(expect.arrayContaining([loose.id]));
    // A later unanswered call, a transcript row or a status edit does not bring it back.
    await human("no_answer", 1);
    await human("transcribed", 2);
    await db.company.update({ where: { id: companyId }, data: { pipelineStatus: "8" } });
    expect(await listed()).toBe(false);
    await human("wants", 3); // they called and asked for work
    expect(await listed()).toBe(true);
  });

  /** They said yes and the job is still running (or is over). */
  const runningJob = async (work: object = {}) => {
    const l = await db.lead.create({ data: { tenantId: 1, companyId, assignedToId: userId, subject: MARK, status: "won", outcome: "won" } });
    await db.work.create({ data: { tenantId: 1, leadId: l.id, companyId, assignedToId: userId, title: MARK, kind: "service", acceptedAt: new Date(), acceptedVia: "before", nextDue: new Date(), ...work } });
    return l;
  };

  it("'ne keressük' leaves a running job alone and says so; a paid one keeps nothing", async () => {
    const lead = await runningJob();
    expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, keptLeadId: lead.id });
    expect(await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ status: "won", outcome: "won" });
    expect(await db.work.findFirstOrThrow({ where: { leadId: lead.id } })).toMatchObject({ cancelledAt: null, nextDue: expect.any(Date) });
    await db.work.updateMany({ where: { leadId: lead.id }, data: { doneAt: new Date(), invoicedAt: new Date(), paidAt: new Date(), nextDue: null } });
    await db.interaction.updateMany({ where: { companyId }, data: { occurredAt: new Date(Date.now() - 61_000) } });
    expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).not.toHaveProperty("keptLeadId", lead.id);
  });

  it.each([false, true])("'ne keressük' cancels every open call of the company, also on closed leads, but not the running job's (campaign %s)", async (campaign) => {
    const order = await runningJob();
    const won = await db.lead.create({ data: { tenantId: 1, companyId, assignedToId: userId, subject: MARK, status: "won", outcome: "won" } });
    const lost = await db.lead.create({ data: { tenantId: 1, companyId, assignedToId: userId, subject: MARK, status: "lost", outcome: "lost" } });
    const kept = await callTask(order.id, new Date());
    const gone = [await callTask(won.id, new Date()), await callTask(lost.id, new Date()), await callTask(null, new Date())];
    if (campaign) await inCampaign();
    audit.mockClear();
    expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, keptLeadId: order.id });
    // Nobody made the appointment call, so it is neither done nor cancelled.
    expect(await db.task.findUniqueOrThrow({ where: { id: kept.id } })).toMatchObject({ status: "created", completedAt: null });
    for (const t of gone) {
      expect((await db.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("cancelled");
      expect(audit).toHaveBeenCalledWith("task", t.id, "update", { status: "created" }, expect.objectContaining({ status: "cancelled" }), expect.anything());
    }
    expect((await getToday(userId, new Date())).callbacks.map((c) => c.taskId).filter((id) => gone.some((t) => t.id === id))).toEqual([]);
  });

  it.each(["wants_offer", "offer_accepted"])("a call that ended in '%s' ends an older \"not interested\"", async (outcome) => {
    await invoiced();
    await human("not_interested", -30 * 60);
    expect(await listed()).toBe(false);
    await human(outcome, -10);
    expect((await getPastCustomers(new Date())).find((r) => r.id === companyId)?.lastCall?.outcome).toBe(outcome);
  });

  it.each(["0", "4"])("company status %s keeps it off the list", async (pipelineStatus) => {
    await invoiced();
    await db.company.update({ where: { id: companyId }, data: { pipelineStatus } });
    expect(await listed()).toBe(false);
  });

  it("the last call shown skips transcripts and corrected rows", async () => {
    await invoiced();
    const wrong = await human("not_interested", -30);
    await human("interested", -40, { supersedesInteractionId: wrong.id });
    await human("transcribed", -1);
    const row = (await getPastCustomers(new Date())).find((r) => r.id === companyId);
    expect(row?.lastCall?.outcome).toBe("interested");
  });

  it.each(["no_answer", "bad_number"] as const)("%s keeps the booked callback open, also in a campaign: an unanswered one is tried again on a later day", async (outcome) => {
    const lead = await openLead({ status: "recall", nextDue: new Date(Date.now() + 60 * DAY) });
    const task = await callTask(lead.id, new Date(), ["callback"]);
    await logPastCall({ companyId, contactId, outcome });
    await inCampaign();
    await db.interaction.updateMany({ where: { companyId }, data: { occurredAt: new Date(Date.now() - 3_600_000) } });
    await logPastCall({ companyId, contactId, outcome });
    expect(await calls()).toHaveLength(2);
    const kept = await db.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(kept.status).toBe("created");
    const onMa = (await getToday(userId, new Date())).callbacks.map((c) => c.taskId).includes(task.id);
    expect([onMa, kept.dueDate! > task.dueDate!]).toEqual(outcome === "no_answer" ? [false, true] : [true, false]);
  });

  it("several addresses in one e-mail field are all listed", async () => {
    await db.person.update({ where: { id: personId }, data: { email: "a@it-hivas.test:::b@it-hivas.test; c@it-hivas.test, d@it-hivas.test" } });
    expect(await logPastCall({ companyId, contactId, outcome: "do_not_call" })).toMatchObject({ success: true, suppressed: true });
    expect(await db.suppression.count({ where: { email: { endsWith: "@it-hivas.test" } } })).toBe(4);
  });

  it("a retry within a minute writes no second call; an already listed address is not an app error", async () => {
    for (const outcome of ["reached", "do_not_call"] as const) {
      await logPastCall({ companyId, contactId, outcome });
      expect(await logPastCall({ companyId, contactId, outcome })).toMatchObject({ success: true });
    }
    expect((await calls()).map((c) => c.outcome)).toEqual(["reached", "not_interested"]);
    expect(reportError).not.toHaveBeenCalled();
    await db.interaction.updateMany({ where: { companyId }, data: { occurredAt: new Date(Date.now() - 61_000) } });
    await logPastCall({ companyId, contactId, outcome: "reached" });
    expect(await calls()).toHaveLength(3);
  });

  it("the weekly report counts wants, bad_number and a reached call, not a plain note", async () => {
    const window = () => ({ from: new Date(Date.now() - 3_600_000), to: new Date(Date.now() + 3_600_000) });
    const counts = async () => Object.fromEntries((await getWeeklyReport(1, window())).callOutcomes.map((o) => [o.outcome, o.count]));
    const before = await counts();
    await human("note", 0);
    for (const outcome of ["reached", "bad_number", "work"] as const) await logPastCall({ companyId, contactId, outcome });
    const after = await counts();
    for (const k of ["reached", "bad_number", "wants"]) expect(after[k] ?? 0).toBe((before[k] ?? 0) + 1);
    expect(after.note).toBeUndefined();
  });

  // The rule behind most of the above: nothing that still needs us may vanish from Ma.
  describe("after any outcome an open lead is on Ma or has a future date", () => {
    const states: [string, () => Promise<number>][] = [
      ["contacting, due today with a callback", async () => {
        const l = await openLead({ status: "contacting", nextDue: new Date(), nextAction: "Ütemezett hívás" });
        await callTask(l.id, new Date(), ["callback"]); return l.id;
      }],
      ["recall, callback today", async () => {
        const l = await openLead({ status: "recall", nextDue: new Date(), nextAction: "Ütemezett hívás" });
        await callTask(l.id, new Date(), ["callback"]); return l.id;
      }],
      ["contacting, only an undated lead with a call task", async () => {
        const l = await openLead({ status: "contacting", nextDue: null });
        await callTask(l.id, new Date()); return l.id;
      }],
      ["recall, no date at all", async () => (await openLead({ status: "recall", nextDue: null })).id],
    ];
    const outcomes = ["no_answer", "reached", "work", "bad_number", "do_not_call"] as const;
    it.each(states.flatMap(([name, make]) => outcomes.flatMap((o) => [false, true].map((c) => [name, o, c, make] as const))))("%s, %s, campaign %s", async (_n, outcome, campaign, make) => {
      const id = await make();
      if (campaign) await inCampaign();
      expect(await logPastCall({ companyId, contactId, outcome })).toMatchObject({ success: true });
      const lead = await db.lead.findUniqueOrThrow({ where: { id } });
      if (lead.outcome !== "open") { expect(outcome).toBe("do_not_call"); return; }
      const now = new Date();
      const today = await getToday(userId, now);
      const due = lead.status === "recall" ? lead.recallDate ?? lead.nextDue : lead.nextDue;
      const shown = today.leads.some((l) => l.id === id) || today.callbacks.some((c) => c.leadId === id);
      expect(shown || (due != null && due > now)).toBe(true);
    });
  });
});
