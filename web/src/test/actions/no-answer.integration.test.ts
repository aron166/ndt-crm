// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** "Nem vette fel" gives the lead a usable next date in every stage. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Nem vette fel";
const EMAIL = "it-nem-vette-fel@example.test";
const DAY = 86_400_000;
const HOUR = 3_600_000;

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer

const syncCalendar = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/integrations/google-calendar", async (orig) => ({ ...(await orig<object>()), syncLeadCallbackEvents: syncCalendar }));

const network = vi.fn(() => { throw new Error("network call in a test"); });
vi.stubGlobal("fetch", network);

describe.skipIf(!enabled)("a call nobody answered (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logLeadCallOutcome: (typeof import("@/lib/leads/service"))["logLeadCallOutcome"];
  let visitBooked: (typeof import("@/lib/leads/service"))["visitBooked"];
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let budapestDay: (typeof import("@/lib/day"))["budapestDay"];
  let userId: number, companyId: number;

  async function clean() {
    const own = { company: { name: MARK } };
    await db.task.deleteMany({ where: own });
    await db.interaction.deleteMany({ where: own });
    await db.leadStatusHistory.deleteMany({ where: { lead: own } });
    await db.lead.deleteMany({ where: own });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: EMAIL } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ logLeadCallOutcome, visitBooked } = await import("@/lib/leads/service"));
    ({ getToday } = await import("@/app/(app)/_today/queries"));
    ({ budapestDay } = await import("@/lib/day"));
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: EMAIL, passwordHash: "x" } })).id;
    companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
  });
  afterEach(() => expect(network).not.toHaveBeenCalled());
  afterAll(async () => { vi.unstubAllGlobals(); await clean(); await db.$disconnect(); });

  const now = () => Date.now();
  const make = (status: string, over: { nextDue?: Date | null; recallDate?: Date; nextAction?: string; attempts?: number; statusEnteredAt?: Date } = {}) =>
    db.lead.create({ data: { tenantId: 1, companyId, assignedToId: userId, status, statusEnteredAt: new Date(now() - 3 * DAY), nextAction: "Lépés", nextDue: new Date(now() - 1000), ...over } });
  const task = (leadId: number, dueDate: Date, over: { title?: string; type?: string; setMembership?: string[]; startsAt?: Date } = {}) =>
    db.task.create({ data: { tenantId: 1, companyId, leadId, assignedToId: userId, title: `Ajánlat utánkövetés: ${MARK}`, type: "call", status: "created", dueDate, setMembership: ["w2_lifecycle"], ...over } });
  const get = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
  const getTask = (id: number) => db.task.findUniqueOrThrow({ where: { id } });
  const noAnswer = async (id: number) =>
    expect(await logLeadCallOutcome(id, { outcome: "no_answer", note: "Nem vette fel" }, { tenantId: 1, userId, actor: "user" })).toMatchObject({ success: true });
  const onMa = async (id: number) => {
    const r = await getToday(userId, new Date());
    return r.leads.some((l) => l.id === id) || r.callbacks.some((c) => c.leadId === id);
  };
  const afterToday = (d: Date | null) => d != null && budapestDay(d) > budapestDay(new Date());

  it.each(["offer_sent", "qualified", "discovery_booked", "demo_booked", "demo_done", "ordered"])("a lead due today in %s is due on a later day", async (status) => {
    const { id } = await make(status);
    expect(await onMa(id)).toBe(true);
    await noAnswer(id);
    const lead = await get(id);
    expect(afterToday(lead.nextDue)).toBe(true);
    expect(lead).toMatchObject({ status, nextAction: "Lépés" });
    expect(await onMa(id)).toBe(false);
  });

  describe("a parked lead", () => {
    // Wednesday 14:30 in Budapest, a call agreed for 15:00.
    const NOW = new Date("2026-11-11T13:30:00Z");
    const AT_15 = new Date("2026-11-11T14:00:00Z");
    beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
    afterEach(() => { vi.useRealTimers(); });
    const ctx = () => ({ tenantId: 1, userId, actor: "user" as const });
    const openCalls = (leadId: number) => db.task.findMany({ where: { leadId, type: "call", status: { in: ["created", "in_progress"] } }, orderBy: { dueDate: "asc" } });
    /** "Később hívjam", for 15:00 today: how a person really parks it. */
    async function agreedForToday(status: string, attempts = 0) {
      const { id } = await make(status, { attempts, nextAction: "Első hívás (SLA)" });
      expect(await logLeadCallOutcome(id, { outcome: "callback_requested", note: "Ma 15:00", callbackAt: AT_15 }, ctx())).toMatchObject({ success: true });
      expect(await get(id)).toMatchObject({ status: "recall", recallDate: AT_15 });
      return id;
    }
    async function stays(id: number) {
      expect(await get(id)).toMatchObject({ status: "recall", nextDue: AT_15, recallDate: AT_15, nextAction: "Visszahívás" });
      const calls = await openCalls(id);
      expect(calls.map((c) => c.dueDate)).toEqual([AT_15]);
    }

    it.each(["new", "contacting"])("a try before the agreed hour leaves the agreed call where it is (parked from %s)", async (status) => {
      const id = await agreedForToday(status);
      await noAnswer(id);
      await stays(id);
    });
    it("nor does a missed call of the morning that an app posts later", async () => {
      const id = await agreedForToday("contacting", 2);
      vi.setSystemTime(new Date("2026-11-11T14:20:00Z"));
      expect(await logLeadCallOutcome(id, { outcome: "no_answer", note: "app", occurredAt: new Date("2026-11-11T08:00:00Z") }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "it-app" })).toMatchObject({ success: true });
      await stays(id);
    });
    it("a visit booked for next week does not take the place of the agreed call", async () => {
      const id = await agreedForToday("contacting");
      await visitBooked(id, 1, new Date("2026-11-18T09:00:00Z"), "single_machine_demo");
      await stays(id);
    });
    it("the agreed call came and nobody answered: back into the chase, the try counted, one next call", async () => {
      const id = await agreedForToday("contacting", 3);
      vi.setSystemTime(new Date("2026-11-11T14:05:00Z"));
      await noAnswer(id);
      const lead = await get(id);
      expect(lead).toMatchObject({ status: "contacting", attempts: 1, nextAction: "2. hívás" });
      const calls = await openCalls(id);
      expect(calls).toHaveLength(1);
      expect(calls[0].dueDate).toEqual(lead.nextDue);
      expect(lead.nextDue!.getTime()).toBeGreaterThan(Date.now());
      vi.setSystemTime(new Date(lead.nextDue!.getTime() + 60_000));
      await noAnswer(id);
      expect(await get(id)).toMatchObject({ status: "contacting", attempts: 2 });
    });
    it("so does a lead parked for any other reason, once its date is there", async () => {
      const { id } = await make("recall", { recallDate: new Date(now() - 1000) });
      await db.lead.update({ where: { id }, data: { recallReason: "no_decision" } });
      await noAnswer(id);
      expect(await get(id)).toMatchObject({ status: "contacting", attempts: 1 });
    });
    it("a call agreed for next week stands when the date before it goes unanswered", async () => {
      const { id } = await make("recall", { recallDate: new Date(now() - 1000) });
      const next = new Date("2026-11-19T09:00:00Z");
      await db.lead.update({ where: { id }, data: { recallReason: "unreachable" } });
      await task(id, next, { title: "Ütemezett hívás: Teszt", setMembership: ["callback"] });
      await noAnswer(id);
      expect(await get(id)).toMatchObject({ status: "recall", nextDue: next, recallDate: next, recallReason: "timing", nextAction: "Ütemezett hívás" });
    });
    it("nobody owns it and an app logs the missed call: the call is kept, the lead stays parked", async () => {
      const { id } = await make("recall", { recallDate: new Date(now() - 1000) });
      await db.lead.update({ where: { id }, data: { recallReason: "timing", assignedToId: null } });
      expect(await logLeadCallOutcome(id, { outcome: "no_answer", note: "app" }, { tenantId: 1, userId: null, actor: "agent", actorAgentId: "it-app" })).toMatchObject({ success: true });
      const lead = await get(id);
      expect(lead.status).toBe("recall");
      expect(afterToday(lead.recallDate)).toBe(true);
    });
    it("given up on twice: the morning job closes it, as before, this call starts no third round", async () => {
      const was = new Date(now() - 1000);
      const { id } = await make("recall", { recallDate: was, nextDue: was });
      await db.lead.update({ where: { id }, data: { recallReason: "unreachable" } });
      for (let i = 0; i < 2; i++) await db.leadStatusHistory.create({ data: { tenantId: 1, leadId: id, fromStatus: "contacting", toStatus: "recall", event: "attempts_exhausted", at: was } });
      await noAnswer(id);
      expect(await get(id)).toMatchObject({ status: "recall", recallDate: was, recallReason: "unreachable" });
    });
  });

  it("the next planned call is the next step, and the one just made waits for it", async () => {
    const { id } = await make("offer_sent", { nextAction: "Ajánlat utánkövetés (2. nap)" });
    const second = await task(id, new Date(now() - 1000), { title: `Ajánlat utánkövetés (2. nap): ${MARK}` });
    const fifth = await task(id, new Date(now() + 3 * DAY), { title: `Ajánlat utánkövetés (5. nap): ${MARK}` });
    await noAnswer(id);
    expect(await get(id)).toMatchObject({ nextDue: fifth.dueDate, nextAction: "Ajánlat utánkövetés (5. nap)" });
    expect(await getTask(second.id)).toMatchObject({ status: "created", dueDate: fifth.dueDate });
    expect(await onMa(id)).toBe(false);
  });

  it("an agreed call that went unanswered is tried again the next workday, not at the next planned call", async () => {
    const { id } = await make("offer_sent");
    const agreed = await task(id, new Date(now() - 1000), { title: "Ütemezett hívás: Teszt", setMembership: ["callback"] });
    const planned = await task(id, new Date(now() + 20 * DAY));
    await noAnswer(id);
    const lead = await get(id);
    expect(afterToday(lead.nextDue)).toBe(true);
    expect(lead.nextDue!.getTime()).toBeLessThan(planned.dueDate!.getTime());
    expect(await getTask(agreed.id)).toMatchObject({ status: "created", dueDate: lead.nextDue });
    expect(await getTask(planned.id)).toMatchObject({ dueDate: planned.dueDate });
  });

  it("what lies ahead stands: a later date, and the visit a lead waits for", async () => {
    const later = new Date(now() + 9 * DAY);
    const { id } = await make("ordered", { nextDue: later });
    await noAnswer(id);
    expect(await get(id)).toMatchObject({ nextDue: later });
    const parked = await make("recall", { recallDate: later });
    await noAnswer(parked.id);
    expect((await get(parked.id)).recallDate).toEqual(later);
  });

  describe("at a fixed hour", () => {
    // Wednesday 10:00 in Budapest: "later today" is only real when the clock stands still.
    const NOW = new Date("2026-11-11T09:00:00Z");
    beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
    afterEach(() => { vi.useRealTimers(); });
    const at14 = new Date("2026-11-11T13:00:00Z");

    it("a call agreed for later today still stands", async () => {
      const { id } = await make("qualified", { nextDue: at14 });
      const t = await task(id, at14, { title: "Ütemezett hívás: Teszt", setMembership: ["callback"] });
      await noAnswer(id);
      expect(await get(id)).toMatchObject({ nextDue: at14 });
      expect(await getTask(t.id)).toMatchObject({ dueDate: at14 });
    });
    it("a demo later today still stands", async () => {
      const { id } = await make("demo_booked", { nextDue: at14, nextAction: "Demó" });
      await task(id, at14, { type: "meeting", startsAt: at14, setMembership: [] });
      await noAnswer(id);
      expect(await get(id)).toMatchObject({ nextDue: at14, nextAction: "Demó" });
    });
    it("our own follow-up planned for later today was this call: next workday", async () => {
      const { id } = await make("offer_sent", { nextDue: at14 });
      await task(id, at14);
      await noAnswer(id);
      expect((await get(id)).nextDue).toEqual(new Date("2026-11-12T09:00:00Z"));
    });
  });

  it("an owed offer is not replaced by a call agreed for weeks ahead", async () => {
    const step = "Ajánlat összeállítása és kiküldése";
    const { id } = await make("qualified", { nextAction: step });
    const offer = await task(id, new Date(now() - 1000), { title: `${step}: ${MARK}`, type: "internal" });
    const far = await task(id, new Date(now() + 14 * DAY), { title: `Visszahívás: ${MARK}`, setMembership: [] });
    await noAnswer(id);
    const lead = await get(id);
    expect(lead.nextAction).toBe(step);
    expect(afterToday(lead.nextDue)).toBe(true);
    expect(lead.nextDue!.getTime()).toBeLessThan(now() + 5 * DAY);
    expect(await getTask(offer.id)).toMatchObject({ status: "created", dueDate: offer.dueDate });
    expect(await getTask(far.id)).toMatchObject({ status: "created", dueDate: far.dueDate });
  });

  it("a due follow-up call beside an owed offer does not take its place either", async () => {
    const step = "Ajánlat összeállítása és kiküldése";
    const { id } = await make("qualified", { nextAction: step });
    await task(id, new Date(now() - 1000), { title: `${step}: ${MARK}`, type: "internal" });
    await task(id, new Date(now() - 1000), { title: `Utánkövetés: ${MARK}` });
    await task(id, new Date(now() + 14 * DAY), { title: `Visszahívás: ${MARK}`, setMembership: [] });
    await noAnswer(id);
    const lead = await get(id);
    expect(lead.nextAction).toBe(step);
    expect(lead.nextDue!.getTime()).toBeLessThan(now() + 5 * DAY);
  });

  it("the calendar follows the call that moved, whoever logged it", async () => {
    const { id } = await make("offer_sent");
    await task(id, new Date(now() - 1000), { title: "Ütemezett hívás: Teszt", setMembership: ["callback"] });
    syncCalendar.mockClear();
    await noAnswer(id);
    expect(syncCalendar).toHaveBeenCalledWith(1, id);
  });

  describe("a call logged or corrected late, or one before the agreed hour", () => {
    // Wednesday 15:00 in Budapest. The call in question was made on Tuesday at 10:00.
    const NOW = new Date("2026-11-11T14:00:00Z");
    const YESTERDAY = new Date("2026-11-10T09:00:00Z");
    const TODAY_10 = new Date("2026-11-11T09:00:00Z");
    const TODAY_17 = new Date("2026-11-11T16:00:00Z");
    beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
    afterEach(() => { vi.useRealTimers(); });
    const call = (leadId: number, outcome: string) =>
      db.interaction.create({ data: { tenantId: 1, companyId, leadId, userId, type: "call", direction: "outbound", outcome, notes: "x", occurredAt: YESTERDAY, createdAt: YESTERDAY } });
    const agreedCall = (leadId: number, due: Date) =>
      db.task.create({ data: { tenantId: 1, companyId, leadId, assignedToId: userId, title: "Ütemezett hívás: Teszt", type: "call", status: "created", dueDate: due, setMembership: ["callback"], createdAt: new Date("2026-11-11T07:00:00Z") } });
    const log = async (id: number, over: object) =>
      expect(await logLeadCallOutcome(id, { outcome: "no_answer", note: "Nem vette fel", ...over }, { tenantId: 1, userId, actor: "user" })).toMatchObject({ success: true });

    it.each(["offer_sent", "qualified", "contacting", "new"])("correcting yesterday's call to no answer leaves today's agreed call alone (%s)", async (status) => {
      const { id } = await make(status, { nextDue: TODAY_10, nextAction: "Ütemezett hívás" });
      const old = await call(id, "callback_requested");
      const t = await agreedCall(id, TODAY_10);
      await log(id, { supersedesInteractionId: old.id });
      expect(await get(id)).toMatchObject({ nextDue: TODAY_10, nextAction: "Ütemezett hívás" });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_10 });
    });
    it("nor the call planned for today, and the same missed call is not counted twice", async () => {
      const { id } = await make("contacting", { nextDue: TODAY_10, nextAction: "3. hívás", attempts: 2 });
      const old = await call(id, "no_answer");
      const t = await task(id, TODAY_10, { title: `3. hívás: ${MARK}` });
      await log(id, { supersedesInteractionId: old.id });
      expect(await get(id)).toMatchObject({ nextDue: TODAY_10, nextAction: "3. hívás", attempts: 2 });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_10 });
    });
    it("a transcript of yesterday's call, read today, leaves today's agreed call alone", async () => {
      const { id } = await make("contacting", { nextDue: TODAY_10, nextAction: "Ütemezett hívás", attempts: 1 });
      const old = await call(id, "transcribed");
      const t = await agreedCall(id, TODAY_10);
      await log(id, { supersedesInteractionId: old.id, occurredAt: YESTERDAY });
      expect(await get(id)).toMatchObject({ nextDue: TODAY_10, nextAction: "Ütemezett hívás", attempts: 2 });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_10 });
    });
    it("a transcript of yesterday's call still gives an overdue lead its next date", async () => {
      const { id } = await make("offer_sent", { nextDue: new Date(YESTERDAY.getTime() - HOUR) });
      const old = await call(id, "transcribed");
      await log(id, { supersedesInteractionId: old.id });
      expect((await get(id)).nextDue).toEqual(TODAY_10);
    });
    it("correcting it to another result keeps a call agreed since then", async () => {
      const { id } = await make("contacting", { nextDue: TODAY_17, nextAction: "Ütemezett hívás" });
      const old = await call(id, "no_answer");
      const wrong = await db.task.create({ data: { tenantId: 1, companyId, leadId: id, title: "Visszahívás: Teszt", type: "call", status: "created", dueDate: TODAY_17, createdAt: YESTERDAY } });
      const t = await agreedCall(id, TODAY_17);
      await log(id, { outcome: "wants_offer", supersedesInteractionId: old.id });
      expect(await get(id)).toMatchObject({ status: "qualified" });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_17 });
      expect(await getTask(wrong.id)).toMatchObject({ status: "done" });
    });
    it("nor does it close one made before the call and moved to a later date since", async () => {
      const { id } = await make("contacting", { nextDue: TODAY_17, nextAction: "Ütemezett hívás" });
      const old = await call(id, "no_answer");
      const t = await agreedCall(id, TODAY_17);
      await db.task.update({ where: { id: t.id }, data: { createdAt: new Date("2026-11-09T09:00:00Z") } });
      await log(id, { outcome: "wants_offer", supersedesInteractionId: old.id });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_17 });
    });
    it.each([[true, "callback_requested"], [false, "callback_requested"], [true, "wrong_number"]])("an app that reads yesterday's call today (from a transcript: %s) does not replace the call agreed since: %s", async (queued, outcome) => {
      const { id } = await make("contacting", { nextDue: TODAY_17, nextAction: "Ütemezett hívás" });
      const old = await call(id, "transcribed");
      const t = await agreedCall(id, TODAY_17);
      const input = { outcome, note: "Pénteken hívjuk", ...(outcome === "callback_requested" ? { callbackAt: new Date(NOW.getTime() + 2 * DAY).toISOString() } : {}), ...(queued ? { supersedesInteractionId: old.id } : { occurredAt: YESTERDAY }) };
      const app = { tenantId: 1, userId: null, actor: "agent", actorAgentId: "test" } as const;
      expect(await logLeadCallOutcome(id, input, app)).toHaveProperty("error");
      expect(await get(id)).toMatchObject({ status: "contacting", nextDue: TODAY_17, nextAction: "Ütemezett hívás" });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_17 });
      expect(await db.interaction.count({ where: { leadId: id } })).toBe(1);
      // Agreed before that call, the new date is the newer word.
      const before = new Date(YESTERDAY.getTime() - DAY);
      await db.$executeRaw`UPDATE tasks SET created_at = ${before}, updated_at = ${before} WHERE id = ${t.id}`;
      expect(await logLeadCallOutcome(id, input, app)).toMatchObject({ success: true });
    });
    it.each([["new", 0, 1], ["contacting", 2, 3], ["contacting", 7, 7]])("a try before the agreed hour counts, the agreed call stands (%s, %s tries)", async (status, attempts, after) => {
      const { id } = await make(status as string, { nextDue: TODAY_17, nextAction: "Ütemezett hívás", attempts: attempts as number });
      const t = await agreedCall(id, TODAY_17);
      await log(id, {});
      expect(await get(id)).toMatchObject({ status: "contacting", nextDue: TODAY_17, nextAction: "Ütemezett hívás", attempts: after });
      expect(await getTask(t.id)).toMatchObject({ status: "created", dueDate: TODAY_17 });
      expect(await db.task.count({ where: { leadId: id, type: "call", status: "created" } })).toBe(1);
    });
  });

  it("an older lead still being chased is not due again right after the call", async () => {
    const { id } = await make("contacting", { attempts: 1, statusEnteredAt: new Date(now() - 10 * DAY) });
    await noAnswer(id);
    const lead = await get(id);
    expect(lead.attempts).toBe(2);
    expect(lead.nextDue!.getTime()).toBeGreaterThan(now() + 24 * HOUR);
    expect(await onMa(id)).toBe(false);
  });
});
