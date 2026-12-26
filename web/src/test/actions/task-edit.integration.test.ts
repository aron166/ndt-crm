// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Saving the task form keeps the agreed hour and takes the lead's date along. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Feladat szerkesztés";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({ ...(await orig<typeof import("@/lib/actor")>()), requireCrmUser: async () => null, getActor: async () => ({ userId: null, email: null }) }));

describe.skipIf(!enabled)("saving the task form (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let updateTask: (typeof import("@/app/actions/tasks"))["updateTask"];
  let createTask: (typeof import("@/app/actions/tasks"))["createTask"];
  async function clean() {
    await db.task.deleteMany({ where: { title: { startsWith: MARK } } });
    await db.lead.deleteMany({ where: { subject: MARK } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ updateTask, createTask } = await import("@/app/actions/tasks"));
  });
  beforeEach(clean);
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const half3 = new Date("2027-01-12T13:30:00Z"); // 14:30 in Budapest, winter
  const lead = (over: { status?: string; nextDue?: Date; recallDate?: Date } = {}) =>
    db.lead.create({ data: { tenantId: 1, subject: MARK, status: "contacting", nextDue: half3, nextAction: "Visszahívás", ...over } });
  const task = (leadId: number, over: { type?: string; title?: string; dueDate?: Date; startsAt?: Date } = {}) =>
    db.task.create({ data: { tenantId: 1, leadId, title: MARK, type: "call", status: "created", dueDate: half3, ...over } });
  const getLead = (id: number) => db.lead.findUniqueOrThrow({ where: { id } });
  const getTask = (id: number) => db.task.findUniqueOrThrow({ where: { id } });
  async function save(id: number, day: string, type = "call", status = "created") {
    const f = new FormData();
    for (const [k, v] of Object.entries({ title: `${MARK} új cím`, type, status, dueDate: day })) f.set(k, v);
    expect(await updateTask(id, f)).toEqual({ success: true });
  }

  it("a new title leaves the agreed hour and the lead alone", async () => {
    const l = await lead();
    const t = await task(l.id);
    await save(t.id, "2027-01-12");
    expect(await getTask(t.id)).toMatchObject({ title: `${MARK} új cím`, dueDate: half3 });
    expect((await getLead(l.id)).nextDue).toEqual(half3);
  });
  it("an hour just after midnight belongs to its day in Budapest, which is the day the form shows", async () => {
    const at = new Date("2027-01-11T23:34:00Z"); // 00:34 on the 12th
    const l = await lead({ nextDue: at });
    const t = await task(l.id, { dueDate: at });
    await save(t.id, "2027-01-12");
    expect((await getTask(t.id)).dueDate).toEqual(at);
    await save(t.id, "2027-01-11"); // the day before is another day
    expect((await getTask(t.id)).dueDate).toEqual(new Date("2027-01-10T23:34:00Z"));
  });
  it("another day keeps the hour, also over the clock change, and the lead moves with it", async () => {
    const l = await lead();
    const t = await task(l.id);
    await save(t.id, "2027-06-15");
    const due = new Date("2027-06-15T12:30:00Z"); // 14:30 in Budapest, summer
    expect((await getTask(t.id)).dueDate).toEqual(due);
    expect(await getLead(l.id)).toMatchObject({ nextDue: due, recallDate: null });
  });
  it("a parked lead's recall date moves too; a lead that waits for something else does not", async () => {
    const parked = await lead({ status: "recall", recallDate: half3 });
    await save((await task(parked.id)).id, "2027-01-20");
    const due = new Date("2027-01-20T13:30:00Z");
    expect(await getLead(parked.id)).toMatchObject({ nextDue: due, recallDate: due });
    const other = new Date("2027-01-14T09:00:00Z");
    const busy = await lead({ nextDue: other });
    await save((await task(busy.id)).id, "2027-01-20");
    expect((await getLead(busy.id)).nextDue).toEqual(other);
  });
  it("a parked lead whose call got another day is not closed as unreachable on that day", async () => {
    const parked = await lead({ status: "recall", recallDate: half3 });
    await db.lead.update({ where: { id: parked.id }, data: { recallReason: "unreachable" } });
    const t = await task(parked.id);
    await send(t.id, { title: `${MARK} csak a cím` });
    expect((await getLead(parked.id)).recallReason).toBe("unreachable"); // nothing was agreed
    await save(t.id, "2027-01-20");
    expect(await getLead(parked.id)).toMatchObject({ recallDate: new Date("2027-01-20T13:30:00Z"), recallReason: "timing" });
  });
  it("a visit's start goes with its day", async () => {
    const l = await lead();
    const t = await task(l.id, { type: "meeting", startsAt: half3 });
    await save(t.id, "2027-01-13", "meeting");
    const due = new Date("2027-01-13T13:30:00Z");
    expect(await getTask(t.id)).toMatchObject({ dueDate: due, startsAt: due });
    expect((await getLead(l.id)).nextDue).toEqual(due);
  });
  it("a task with a day only stays a day, and an emptied date is cleared without touching the lead", async () => {
    const day = new Date("2027-01-12");
    const l = await lead({ nextDue: day });
    const t = await task(l.id, { dueDate: day });
    await save(t.id, "2027-01-15");
    expect((await getTask(t.id)).dueDate).toEqual(new Date("2027-01-15"));
    await save(t.id, "");
    expect((await getTask(t.id)).dueDate).toBeNull();
    expect((await getLead(l.id)).nextDue).toEqual(new Date("2027-01-15"));
  });
  it("moved past another open call, that call is the lead's next step", async () => {
    const l = await lead();
    const t = await task(l.id);
    const soon = new Date("2027-01-15T09:00:00Z");
    await task(l.id, { title: `${MARK} 5. nap: Minta Kft.`, dueDate: soon });
    await task(l.id, { title: `${MARK} régi`, dueDate: new Date("2026-01-02T09:00:00Z") }); // late since long ago: not what the lead waited for
    await save(t.id, "2027-03-01");
    expect(await getLead(l.id)).toMatchObject({ nextDue: soon, nextAction: `${MARK} 5. nap` });
  });
  it("closed in the same save, the lead does not wait for it", async () => {
    const l = await lead();
    await save((await task(l.id)).id, "2027-03-01", "call", "done");
    expect((await getLead(l.id)).nextDue).toEqual(half3);
  });
  const send = async (id: number, fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    expect(await updateTask(id, f)).toEqual({ success: true });
  };
  it("a title saved from a window opened earlier leaves what a colleague did meanwhile: the call done, or moved with its lead", async () => {
    const l = await lead();
    const t = await task(l.id);
    await save(t.id, "2027-01-20");
    const moved = new Date("2027-01-20T13:30:00Z");
    await db.task.update({ where: { id: t.id }, data: { status: "done", description: "kolléga", category: "revenue_generating", actualMinutes: 25, estimatedMinutes: 30, costCode: "KID", costQuantity: 80, costUnit: "km", costUnitRate: 300, costAmount: 24000 } });
    await send(t.id, { title: `${MARK} csak a cím` });
    const now = await getTask(t.id);
    expect(now).toMatchObject({ title: `${MARK} csak a cím`, type: "call", status: "done", dueDate: moved, description: "kolléga", category: "revenue_generating", actualMinutes: 25, estimatedMinutes: 30, costCode: "KID", costUnit: "km" });
    expect([now.costQuantity, now.costUnitRate, now.costAmount].map(Number)).toEqual([80, 300, 24000]);
    expect((await getLead(l.id)).nextDue).toEqual(moved);
  });
  it("a field sent empty is emptied, and the amount follows the one cost field that was sent", async () => {
    const l = await lead();
    const t = await task(l.id);
    await db.task.update({ where: { id: t.id }, data: { description: "régi", estimatedMinutes: 30, costQuantity: 80, costUnitRate: 300, costAmount: 24000 } });
    await send(t.id, { description: "", estimatedMinutes: "", costQuantity: "10" });
    const now = await getTask(t.id);
    expect(now).toMatchObject({ title: MARK, description: null, estimatedMinutes: null, dueDate: half3 });
    expect([now.costQuantity, now.costUnitRate, now.costAmount].map(Number)).toEqual([10, 300, 3000]);
    await send(t.id, { costUnitRate: "" });
    expect(await getTask(t.id)).toMatchObject({ costUnitRate: null, costAmount: null });
  });
  it("an empty title is refused, and a task that is gone says so", async () => {
    const f = new FormData();
    f.set("title", " ");
    expect(await updateTask((await task((await lead()).id)).id, f)).toEqual({ error: "Title is required" });
    f.set("title", "x");
    expect(await updateTask(2_000_000_000, f)).toEqual({ error: expect.any(String) });
  });
  it("a company and a person chosen on a task are saved, one that is deleted is refused, a task without a type keeps none", async () => {
    const [company, gone] = await Promise.all([null, new Date()].map((deletedAt) => db.company.create({ data: { tenantId: 1, name: MARK, deletedAt } })));
    const person = await db.person.create({ data: { tenantId: 1, firstName: "Teszt", lastName: MARK } });
    const t = await db.task.create({ data: { tenantId: 1, title: MARK, type: null, status: "created" } });
    await send(t.id, { companyId: String(company.id), personId: String(person.id) });
    expect(await getTask(t.id)).toMatchObject({ companyId: company.id, personId: person.id, type: null });
    const f = new FormData();
    f.set("companyId", String(gone.id));
    expect(await updateTask(t.id, f)).toEqual({ error: "Company not found" });
    await send(t.id, { companyId: "" });
    expect(await getTask(t.id)).toMatchObject({ companyId: null, personId: person.id });
    await db.task.delete({ where: { id: t.id } });
    await db.person.delete({ where: { id: person.id } });
    await db.company.deleteMany({ where: { name: MARK } });
  });
  it("a subtask can carry its parent's company also after that was deleted, no other deleted one", async () => {
    const [own, other] = await Promise.all([1, 2].map(() => db.company.create({ data: { tenantId: 1, name: MARK, deletedAt: new Date() } })));
    const parent = await db.task.create({ data: { tenantId: 1, title: MARK, status: "created", companyId: own.id } });
    const sub = (companyId: number) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ title: `${MARK} al`, companyId, parentTaskId: parent.id })) f.set(k, String(v));
      return createTask(f);
    };
    expect(await sub(other.id)).toEqual({ error: "Company not found" });
    expect(await sub(own.id)).toEqual({ success: true });
    expect(await db.task.findFirst({ where: { parentTaskId: parent.id } })).toMatchObject({ companyId: own.id });
    await db.task.deleteMany({ where: { parentTaskId: parent.id } });
    await db.task.delete({ where: { id: parent.id } });
    await db.company.deleteMany({ where: { name: MARK } });
  });
  it("when the lead cannot be saved the task is not either, so a second try moves both", async () => {
    const l = await lead();
    const t = await task(l.id);
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION it_refuse() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER it_refuse BEFORE UPDATE ON leads FOR EACH ROW WHEN (OLD.id = ${l.id}) EXECUTE FUNCTION it_refuse()`);
    try { await expect(save(t.id, "2027-01-20")).rejects.toThrow(); } finally {
      await db.$executeRawUnsafe("DROP TRIGGER it_refuse ON leads");
      await db.$executeRawUnsafe("DROP FUNCTION it_refuse()");
    }
    expect((await getTask(t.id)).dueDate).toEqual(half3);
    await save(t.id, "2027-01-20");
    const due = new Date("2027-01-20T13:30:00Z");
    expect([(await getTask(t.id)).dueDate, (await getLead(l.id)).nextDue]).toEqual([due, due]);
  });
});
