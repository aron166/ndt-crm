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
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
    await db.user.deleteMany({ where: { email: EMAIL } });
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

  it("counts invoices without credit notes, and skips deleted companies and other tenants", async () => {
    const make = (tenantId: number, name: string, deletedAt: Date | null = null) =>
      db.company.create({ data: { tenantId, name: `${MARK} ${name}`, deletedAt } });
    const [ok, gone, alien] = [await make(1, "cég"), await make(1, "törölt", now), await make(tenant2, "idegen")];
    const inv = (c: { id: number; tenantId: number; name: string }, netAmount: number, year: number) =>
      ({ tenantId: c.tenantId, companyId: c.id, companyName: c.name, netAmount, year });
    await db.invoice.createMany({
      data: [inv(ok, 100, 2021), inv(ok, 100, 2022), inv(ok, -100, 2023), inv(gone, 100, 2023), inv(alien, 100, 2023)],
    });
    const rows = await getPastCustomers(now);
    expect(rows.find((r) => r.id === ok.id)).toMatchObject({ invoices: 2, lastYear: 2022, group: "other" });
    expect(rows.some((r) => r.id === gone.id || r.id === alien.id)).toBe(false);
  });
});
