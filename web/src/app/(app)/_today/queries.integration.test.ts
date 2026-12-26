// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * What only a real database can show: a task whose set_membership is NULL is not lost, another tenant's
 * rows stay out, and the invoice count skips credit notes. Skipped unless CONTENT_IT_DATABASE_URL is local.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const EMAIL = "it-today@example.test";
const MARK = "IT Ma";

describe.skipIf(!enabled)("Ma and Régi ügyfelek (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let getToday: (typeof import("./queries"))["getToday"];
  let getPastCustomers: (typeof import("../companies/past/queries"))["getPastCustomers"];
  let userId: number;
  let tenant2: number;
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 3_600_000);

  async function clean() {
    await db.task.deleteMany({ where: { title: { startsWith: MARK } } });
    await db.lead.deleteMany({ where: { subject: { startsWith: MARK } } });
    await db.invoice.deleteMany({ where: { companyName: { startsWith: MARK } } });
    await db.contact.deleteMany({ where: { company: { name: { startsWith: MARK } } } });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.user.deleteMany({ where: { email: { endsWith: EMAIL } } });
    await db.tenant.deleteMany({ where: { name: MARK } });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ getToday } = await import("./queries"));
    ({ getPastCustomers } = await import("../companies/past/queries"));
    await clean();
    tenant2 = (await db.tenant.create({ data: { name: MARK, slug: "it-ma" } })).id;
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: EMAIL, passwordHash: "x" } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  it("lists my due lead once and keeps tasks with a NULL tag list, own tenant only", async () => {
    const lead = await db.lead.create({
      data: { tenantId: 1, assignedToId: userId, subject: `${MARK} lead`, message: "Födém vizsgálat", status: "new", nextDue: yesterday },
    });
    const base = { tenantId: 1, assignedToId: userId, dueDate: yesterday, status: "created" };
    const call = await db.task.create({ data: { ...base, title: `${MARK} hívás`, type: "call", leadId: lead.id } });
    const mail = await db.task.create({ data: { ...base, title: `${MARK} levél`, type: "email", leadId: lead.id } });
    const alien = await db.task.create({ data: { ...base, tenantId: tenant2, assignedToId: null, title: `${MARK} idegen` } });
    await db.$executeRaw`UPDATE tasks SET set_membership = NULL WHERE id IN (${call.id}, ${mail.id})`;

    const r = await getToday(userId, now);
    expect(r.everyone).toBe(false);
    expect(r.leads.map((l) => [l.id, l.asked])).toEqual([[lead.id, "Födém vizsgálat"]]);
    const taskIds = r.tasks.map((t) => t.id);
    expect(taskIds).toContain(mail.id);
    expect(taskIds).not.toContain(call.id);
    expect(taskIds).not.toContain(alien.id);
  });

  const wipe = async () => {
    await db.task.deleteMany({ where: { title: { startsWith: MARK } } });
    await db.lead.deleteMany({ where: { subject: { startsWith: MARK } } });
  };
  const midday = new Date(now); // due right now: today, whatever hour the suite runs
  const newLead = (assignedToId: number | null, subject: string, nextDue: Date | null) =>
    db.lead.create({ data: { tenantId: 1, assignedToId, subject: `${MARK} ${subject}`, status: "new", nextDue } });

  it("a user with no open lead sees everyone's leads but never a colleague's tasks", async () => {
    await wipe();
    const other = await db.user.create({ data: { tenantId: 1, name: MARK, email: `2-${EMAIL}`, passwordHash: "x" } });
    const l = await newLead(other.id, "másé", yesterday);
    const base = { tenantId: 1, dueDate: yesterday, status: "created" };
    const theirs = await db.task.create({ data: { ...base, assignedToId: other.id, title: `${MARK} kolléga`, type: "email" } });
    const theirCall = await db.task.create({ data: { ...base, assignedToId: other.id, title: `${MARK} kolléga hívása`, type: "call" } });
    const free = await db.task.create({ data: { ...base, assignedToId: null, title: `${MARK} gazdátlan`, type: "email" } });
    const r = await getToday(userId, now);
    expect(r.everyone).toBe(true);
    expect(r.leads.map((x) => x.id)).toContain(l.id);
    const seen = [...r.tasks.map((t) => t.id), ...r.callbacks.map((c) => c.taskId)];
    expect(seen).toContain(free.id);
    expect(seen).not.toContain(theirs.id);
    expect(seen).not.toContain(theirCall.id);
    await wipe();
    await db.user.delete({ where: { id: other.id } });
  });

  it("shows and counts an unassigned due lead next to my own", async () => {
    await wipe();
    const mine = await newLead(userId, "enyém", yesterday);
    const free = await newLead(null, "gazdátlan", yesterday);
    const undated = await newLead(null, "dátum nélkül", null);
    const r = await getToday(userId, now);
    expect(r.everyone).toBe(false);
    expect(r.leads.map((x) => x.id)).toEqual(expect.arrayContaining([mine.id, free.id]));
    expect(r.undated).toBeGreaterThanOrEqual(1);
    expect(r.leads.map((x) => x.id)).not.toContain(undated.id);
  });

  it("lists an untagged follow-up call with the calls, not among the tasks", async () => {
    await wipe();
    await newLead(userId, "enyém", yesterday);
    const call = await db.task.create({ data: { tenantId: 1, assignedToId: userId, title: `${MARK} visszahívás`, type: "call", dueDate: yesterday, status: "created" } });
    const r = await getToday(userId, now);
    expect(r.callbacks.map((c) => c.taskId)).toContain(call.id);
    expect(r.tasks.map((t) => t.id)).not.toContain(call.id);
  });

  it("past the caps, today's lead and today's call are still there and the counts are the real ones", async () => {
    await wipe();
    const old = (i: number) => new Date(now.getTime() - (i + 2) * 24 * 3_600_000);
    await db.lead.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ tenantId: 1, assignedToId: userId, subject: `${MARK} régi ${i}`, status: "new", nextDue: old(i) })) });
    await db.task.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ tenantId: 1, assignedToId: userId, title: `${MARK} régi hívás ${i}`, type: "call", dueDate: old(i), status: "created" })) });
    const lead = await newLead(userId, "mai", midday);
    const call = await db.task.create({ data: { tenantId: 1, assignedToId: userId, title: `${MARK} mai hívás`, type: "call", dueDate: midday, status: "created" } });
    const r = await getToday(userId, now);
    expect(r.leads.map((x) => x.id)).toContain(lead.id);
    expect(r.callbacks.map((c) => c.taskId)).toContain(call.id);
    expect(r.leads.length + r.moreLeads).toBeGreaterThanOrEqual(61);
    expect(r.callbacks.length + r.moreCalls).toBeGreaterThanOrEqual(61);
    await wipe();
  });

  it("the dashboard: my day only, everyone's behind a link, and the pipeline of the sales list", async () => {
    await wipe();
    const { loadDashboard } = await import("./load");
    const { loadLeadRows } = await import("../leads/table/load");
    const { inScope, parseQuery } = await import("../leads/table/rows");
    const other = await db.user.create({ data: { tenantId: 1, name: MARK, email: `5-${EMAIL}`, passwordHash: "x" } });
    const own = await newLead(userId, "enyém", yesterday), theirs = await newLead(other.id, "másé", yesterday), soon = await newLead(userId, "holnaputáni", new Date(now.getTime() + 2 * 24 * 3_600_000));
    await db.task.create({ data: { tenantId: tenant2, title: `${MARK} idegen`, dueDate: new Date(now.getTime() + 24 * 3_600_000), status: "created" } });

    const d = await loadDashboard(1, userId, now, false);
    const rows = [...(d.needs.next ? [d.needs.next] : []), ...d.needs.calls, ...d.needs.booked, ...d.needs.also], hrefs = rows.map((r) => r.href.split("?")[0]);
    expect(hrefs).toContain(`/leads/${own.id}`);
    expect(hrefs).not.toContain(`/leads/${theirs.id}`);
    expect(d.total).toBe(rows.length + d.checkTotal + d.cut.leads + d.cut.calls + d.cut.tasks);
    const list = (await loadLeadRows(1)).rows;
    expect(d.everyoneDue).toBe(inScope(list, parseQuery({ show: "today" }), now).length);
    expect(d.pipeline.count).toBe(inScope(list, parseQuery({}), now).length);
    expect(d.pipeline.kinds.new.count).toBe(inScope(list, parseQuery({ kind: "new" }), now).length);
    const coming = d.coming.flatMap((x) => [...x.booked, ...x.rest]);
    expect(coming.map((x) => x.leadId)).toContain(soon.id);
    expect(coming.map((x) => x.name).join()).not.toContain("idegen");
  });

  it("a parked lead is due on its recall date, not on the day it was parked", async () => {
    await wipe();
    await newLead(userId, "enyém", yesterday);
    const parked = (subject: string, nextDue: Date | null, recallDate: Date | null) =>
      db.lead.create({ data: { tenantId: 1, assignedToId: userId, subject: `${MARK} ${subject}`, status: "recall", nextDue, recallDate } });
    const later = await parked("60 nap múlva", yesterday, new Date(now.getTime() + 60 * 86_400_000));
    const due = await parked("eljött a napja", new Date(now.getTime() - 40 * 86_400_000), yesterday);
    const plain = await parked("nincs visszahívási nap", yesterday, null);
    const r = await getToday(userId, now);
    const ids = r.leads.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining([due.id, plain.id]));
    expect(ids).not.toContain(later.id);
    expect(r.moreLeads).toBe(0);
    expect(r.leads.find((x) => x.id === due.id)!.nextDue).toEqual(yesterday); // the row says how late the recall is
    // A call somebody booked still shows, through its task.
    const task = await db.task.create({ data: { tenantId: 1, assignedToId: userId, leadId: later.id, title: `${MARK} visszahívás`, type: "call", dueDate: midday, status: "created", setMembership: ["callback"] } });
    expect((await getToday(userId, now)).callbacks.map((c) => c.taskId)).toContain(task.id);
  });

  it("counts a parked lead that has neither date apart from the open ones, and not one that waits for its day", async () => {
    await wipe();
    await newLead(userId, "enyém", yesterday);
    const counts = async () => { const r = await getToday(userId, now); return [r.undated, r.undatedParked]; };
    const [open, before] = await counts();
    const parked = (recallDate: Date | null) =>
      db.lead.create({ data: { tenantId: 1, assignedToId: userId, subject: `${MARK} parkol`, status: "recall", nextDue: null, recallDate } });
    await parked(new Date(now.getTime() + 60 * 86_400_000));
    expect(await counts()).toEqual([open, before]);
    await parked(null);
    expect(await counts()).toEqual([open, before + 1]);
  });

  it("a follow-up call with a person uses the number stored on that person's contact", async () => {
    await wipe();
    const company = await db.company.create({ data: { tenantId: 1, name: `${MARK} telefonos` } });
    const [boss, person] = [
      await db.person.create({ data: { tenantId: 1, firstName: "Béla", lastName: MARK } }),
      await db.person.create({ data: { tenantId: 1, firstName: "Anna", lastName: MARK, phone: "+36300000009" } }),
    ];
    await db.contact.create({ data: { tenantId: 1, companyId: company.id, personId: boss.id, phone: "+36300000001", isPrimary: true } });
    await db.contact.create({ data: { tenantId: 1, companyId: company.id, personId: person.id, phone: "+36300000002" } });
    const base = { tenantId: 1, assignedToId: userId, title: `${MARK} hívás`, type: "call", dueDate: yesterday, status: "created", personId: person.id };
    const [withCompany, personOnly] = [await db.task.create({ data: { ...base, companyId: company.id } }), await db.task.create({ data: base })];
    const calls = (await getToday(userId, now)).callbacks;
    const phoneOf = (list: typeof calls, id: number) => list.find((c) => c.taskId === id)?.lead.phone;
    expect(phoneOf(calls, withCompany.id)).toBe("+36300000002");
    expect(phoneOf(calls, personOnly.id)).toBe("+36300000009"); // no company on the task: their own number first
    // No number at this company: their own, and only then the one another company has.
    const other = await db.company.create({ data: { tenantId: 1, name: `${MARK} másik` } });
    await db.contact.create({ data: { tenantId: 1, companyId: other.id, personId: person.id, phone: "+36300000003" } });
    await db.contact.updateMany({ where: { companyId: company.id, personId: person.id }, data: { phone: null } });
    expect(phoneOf((await getToday(userId, now)).callbacks, withCompany.id)).toBe("+36300000009");
    await db.person.update({ where: { id: person.id }, data: { phone: null } });
    expect(phoneOf((await getToday(userId, now)).callbacks, withCompany.id)).toBe("+36300000003");
  });

  it("yesterday's missed call is on the page, on top, however long the old backlog is", async () => {
    await wipe();
    const old = (i: number) => new Date(now.getTime() - (i + 10) * 86_400_000);
    await db.lead.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ tenantId: 1, assignedToId: userId, subject: `${MARK} régi ${i}`, status: "new", nextDue: old(i) })) });
    await db.task.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ tenantId: 1, assignedToId: userId, title: `${MARK} régi hívás ${i}`, type: "call", dueDate: old(i), status: "created" })) });
    const lead = await newLead(userId, "tegnapi", yesterday);
    const call = await db.task.create({ data: { tenantId: 1, assignedToId: userId, title: `${MARK} tegnapi hívás`, type: "call", dueDate: yesterday, status: "created" } });
    const r = await getToday(userId, now);
    expect(r.leads[0].id).toBe(lead.id);
    expect(r.callbacks[0].taskId).toBe(call.id);
    await wipe();
  });

  it("a cancelled invoice is not a job, and skips deleted companies and other tenants", async () => {
    const make = (tenantId: number, name: string, deletedAt: Date | null = null) =>
      db.company.create({ data: { tenantId, name: `${MARK} ${name}`, deletedAt } });
    const [ok, gone, alien] = [await make(1, "cég"), await make(1, "törölt", now), await make(tenant2, "idegen")];
    const inv = (c: { id: number; tenantId: number; name: string }, netAmount: number, year: number) =>
      ({ tenantId: c.tenantId, companyId: c.id, companyName: c.name, netAmount, year });
    await db.invoice.createMany({
      data: [inv(ok, 100, 2021), inv(ok, 100, 2022), inv(ok, -100, 2023), inv(gone, 100, 2023), inv(alien, 100, 2023)],
    });
    const [storno, part] = [await make(1, "sztornózott"), await make(1, "részben jóváírt")];
    await db.invoice.createMany({ data: [inv(storno, 500, 2022), inv(storno, -500, 2022), inv(part, 500, 2022), inv(part, -200, 2022)] });
    const rows = await getPastCustomers(now);
    expect(rows.some((r) => r.id === storno.id)).toBe(false); // its only invoice was cancelled
    expect(rows.find((r) => r.id === part.id)).toMatchObject({ invoices: 1 });
    expect(rows.find((r) => r.id === ok.id)).toMatchObject({ invoices: 1, lastYear: 2021, group: "other" });
    expect(rows.some((r) => r.id === gone.id || r.id === alien.id)).toBe(false);
  });
});
