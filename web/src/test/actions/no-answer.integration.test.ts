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

const network = vi.fn(() => { throw new Error("network call in a test"); });
vi.stubGlobal("fetch", network);

describe.skipIf(!enabled)("a call nobody answered (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logLeadCallOutcome: (typeof import("@/lib/leads/service"))["logLeadCallOutcome"];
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
    ({ logLeadCallOutcome } = await import("@/lib/leads/service"));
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

  it("a parked lead due today moves its recall date too", async () => {
    const { id } = await make("recall", { recallDate: new Date(now() - 1000) });
    await noAnswer(id);
    const lead = await get(id);
    expect(afterToday(lead.recallDate)).toBe(true);
    expect(lead.nextDue).toEqual(lead.recallDate);
    expect(await onMa(id)).toBe(false);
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

  it("an older lead still being chased is not due again right after the call", async () => {
    const { id } = await make("contacting", { attempts: 1, statusEnteredAt: new Date(now() - 10 * DAY) });
    await noAnswer(id);
    const lead = await get(id);
    expect(lead.attempts).toBe(2);
    expect(lead.nextDue!.getTime()).toBeGreaterThan(now() + 24 * HOUR);
    expect(await onMa(id)).toBe(false);
  });
});
