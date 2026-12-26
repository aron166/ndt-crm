// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The next step of a company or a person with no opportunity behind it (V2 spec-changes, fix 5), on a real database: it has a date
 * and an owner, stands in Today with the name of the customer, and never crosses businesses. Skipped unless CONTENT_IT_DATABASE_URL is local.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const now = new Date();
// The day in Budapest: around midnight it is not the day of the server.
const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(now.getTime() + n * 86_400_000);
let current = 0;
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => current }));

describe.skipIf(!enabled)("next steps (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let lib: typeof import("./next-steps");
  let getToday: (typeof import("@/app/(app)/_today/queries"))["getToday"];
  let tenantId: number, other: number, userId: number, stranger: number, companyId: number, personId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    lib = await import("./next-steps");
    ({ getToday } = await import("@/app/(app)/_today/queries"));
    const at = Date.now();
    tenantId = current = (await db.tenant.create({ data: { name: "IT Lepes", slug: `it-step-${at}` } })).id;
    other = (await db.tenant.create({ data: { name: "IT Masik", slug: `it-step-b-${at}` } })).id;
    userId = (await db.user.create({ data: { name: "IT Owner", email: `it-step-${at}@x.test`, passwordHash: "x", tenantId } })).id;
    stranger = (await db.user.create({ data: { name: "IT Stranger", email: `it-step-b-${at}@x.test`, passwordHash: "x", tenantId: other } })).id;
  });
  beforeEach(async () => {
    await db.task.deleteMany({ where: { tenantId } });
    await db.lead.deleteMany({ where: { tenantId } });
    companyId = (await db.company.create({ data: { tenantId, name: "Minta Kft." } })).id;
    personId = (await db.person.create({ data: { tenantId, firstName: "Anna", lastName: "Teszt", phone: "+36301110000" } })).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  const save = (of: import("./next-steps").StepOf, o: object = {}, id?: number) => lib.saveNextStep(tenantId, of, { title: "Ask about spring", type: "email", day: day(0), ownerId: userId, ...o }, id);

  it("stands in Today under the customer's name and leads to their page: a company, and a person without one", async () => {
    const a = await save({ companyId }), b = await save({ personId }), c = await save({ personId }, { type: "call", title: "Call Anna" });
    if ("error" in a || "error" in b || "error" in c) throw new Error("not saved");
    const t = await getToday(userId, now);
    expect(t.tasks.map((x) => [x.id, x.context, x.href]).sort()).toEqual([[a.taskId, "Minta Kft.", `/companies/${companyId}`], [b.taskId, "Teszt Anna", `/persons/${personId}`]].sort());
    expect(t.callbacks.map((x) => [x.taskId, x.lead.name, x.lead.phone, x.href])).toEqual([[c.taskId, "Teszt Anna", "+36301110000", `/persons/${personId}`]]);
  });

  it("the first one due is the next step; done or belonging to an opportunity it is not", async () => {
    await save({ companyId }, { title: "Later", day: day(9) });
    const soon = await save({ companyId }, { title: "Sooner", day: day(2) });
    const lead = await db.lead.create({ data: { tenantId, companyId, subject: "Slab", status: "contacting", nextAction: "Call back", nextDue: new Date(day(1)) } });
    await db.task.create({ data: { tenantId, companyId, leadId: lead.id, title: "Of the opportunity", status: "created", dueDate: new Date(day(1)) } });
    expect((await lib.nextStepsOf(tenantId, { companyId })).map((x) => [x.title, x.owner])).toEqual([["Sooner", "IT Owner"], ["Later", "IT Owner"]]);
    // The list says what really comes first, whichever it is.
    expect((await lib.nextStepIn(tenantId, "company", [companyId])).get(companyId)).toEqual({ title: "Call back", due: new Date(day(1)) });
    await db.lead.update({ where: { id: lead.id }, data: { outcome: "lost" } });
    expect((await lib.nextStepIn(tenantId, "company", [companyId])).get(companyId)?.title).toBe("Sooner");
    await db.task.update({ where: { id: (soon as { taskId: number }).taskId }, data: { status: "done" } });
    expect((await lib.nextStepsOf(tenantId, { companyId })).map((x) => x.title)).toEqual(["Later"]);
  });

  it("in a list an hour nobody agreed is only its day, an agreed one keeps it", async () => {
    const at = new Date(day(2)); at.setUTCHours(8);
    const other = (await db.company.create({ data: { tenantId, name: "IT hour" } })).id;
    const task = await db.task.create({ data: { tenantId, companyId: other, title: "Ring them", type: "call", status: "created", dueDate: at } });
    const due = async () => (await lib.nextStepIn(tenantId, "company", [other])).get(other)?.due;
    expect(await due()).toEqual(new Date(day(2)));
    await db.task.update({ where: { id: task.id }, data: { setMembership: ["callback"] } });
    expect(await due()).toEqual(at);
    // The same for the step of an opportunity; a paused one waits for the day it is taken up again.
    const hour = new Date(day(1)); hour.setUTCHours(9);
    const lead = await db.lead.create({ data: { tenantId, companyId: other, subject: "IT", status: "contacting", nextAction: "Call", nextDue: hour } });
    expect(await due()).toEqual(new Date(day(1)));
    const agreed = await db.task.create({ data: { tenantId, companyId: other, leadId: lead.id, title: "Call", type: "call", status: "created", dueDate: hour, setMembership: ["callback"] } });
    expect(await due()).toEqual(hour);
    await db.task.update({ where: { id: agreed.id }, data: { status: "done" } });
    expect(await due()).toEqual(new Date(day(1)));
    await db.lead.update({ where: { id: lead.id }, data: { status: "recall", recallDate: new Date(day(5)) } });
    expect(await due()).toEqual(at);
  });

  it("on the customer's page too, for the next step and those after it", async () => {
    const at = new Date(day(2)); at.setUTCHours(8);
    const task = (title: string, o: object) => db.task.create({ data: { tenantId, companyId, title, type: "call", status: "created", dueDate: at, ...o } });
    await task("Free", {}); await task("Agreed", { setMembership: ["callback"] }); await task("Visit", { type: "meeting", startsAt: at }); await task("Undated", { dueDate: null });
    const steps = await lib.nextStepsOf(tenantId, { companyId });
    expect(new Map(steps.map((x) => [x.title, x.due]))).toEqual(new Map([["Free", new Date(day(2))], ["Agreed", at], ["Visit", at], ["Undated", null]]));
  });

  it("is changed in place, and not once it is done", async () => {
    const r = await save({ personId }) as { taskId: number };
    expect(await save({ personId }, { title: "Other words", day: day(3) }, r.taskId)).toEqual(r);
    expect(await lib.nextStepsOf(tenantId, { personId })).toEqual([expect.objectContaining({ title: "Other words", due: new Date(day(3)) })]);
    await db.task.update({ where: { id: r.taskId }, data: { status: "done" } });
    expect(await save({ personId }, { title: "Too late" }, r.taskId)).toHaveProperty("error");
  });

  it("a change of one thing leaves the rest: the hour, the kind, and a day that has passed", async () => {
    const at = new Date(Date.UTC(2027, 0, 11, 13, 30)); // 14:30 in Budapest
    const t = await db.task.create({ data: { tenantId, companyId, title: "Bejárás", type: "meeting", status: "created", dueDate: at, startsAt: at, assignedToId: userId } });
    const change = (o: object) => lib.saveNextStep(tenantId, { companyId }, o as never, t.id);
    const row = () => db.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(await change({ title: "Walk the site" })).toEqual({ taskId: t.id });
    expect(await row()).toMatchObject({ title: "Walk the site", type: "meeting", dueDate: at, startsAt: at, assignedToId: userId });
    expect(await change({ day: "2027-07-12" })).toEqual({ taskId: t.id });
    const summer = new Date(Date.UTC(2027, 6, 12, 12, 30)); // 14:30 again
    expect(await row()).toMatchObject({ dueDate: summer, startsAt: summer });
    await db.task.update({ where: { id: t.id }, data: { dueDate: new Date(day(-5)) } });
    expect(await change({ title: "Still to do" })).toEqual({ taskId: t.id });
    expect(await change({ day: day(-3) })).toEqual({ error: "The next step is in the past" });
    expect(await lib.saveNextStep(tenantId, { companyId }, { title: "New" } as never)).toHaveProperty("error");
  });

  it("refuses one without words, date or owner, in the past, for a deleted customer, and across businesses", async () => {
    expect(await save({ companyId }, { title: " " })).toEqual({ error: "Say what the next step is" });
    expect(await save({ companyId }, { day: "" })).toEqual({ error: "Give the next step a date" });
    expect(await save({ companyId }, { day: day(-2) })).toEqual({ error: "The next step is in the past" });
    expect(await save({ companyId }, { ownerId: NaN })).toEqual({ error: "Choose who does it" });
    expect(await save({ companyId }, { ownerId: stranger })).toEqual({ error: "User not found" });
    expect(await lib.saveNextStep(other, { companyId }, { title: "Mine now", type: "call", day: day(1), ownerId: stranger })).toEqual({ error: "Company not found" });
    await db.person.update({ where: { id: personId }, data: { deletedAt: new Date() } });
    expect(await save({ personId })).toEqual({ error: "Person not found" });
    expect(await db.task.count({ where: { tenantId: { in: [tenantId, other] } } })).toBe(0);
  });
});
