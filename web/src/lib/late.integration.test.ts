// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";

/** The counts of the menu against the lists they stand beside, on a real database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
let current = 0;
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => current }));

// Noon in Budapest, so "today" has hours on both sides.
const now = new Date("2026-03-11T11:00:00Z");
const at = (days: number, hour = 9) => new Date(Date.UTC(2026, 2, 11 + days, hour));

describe.skipIf(!enabled)("late counts (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let lateCounts: (typeof import("./late"))["lateCounts"];
  let tenantId: number, other: number, me: number, colleague: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ lateCounts } = await import("./late"));
    const mark = Date.now();
    tenantId = current = (await db.tenant.create({ data: { name: "IT Late", slug: `it-late-${mark}` } })).id;
    other = (await db.tenant.create({ data: { name: "IT Late B", slug: `it-late-b-${mark}` } })).id;
    me = (await db.user.create({ data: { name: "IT Me", email: `it-late-${mark}@x.test`, passwordHash: "x", tenantId } })).id;
    colleague = (await db.user.create({ data: { name: "IT Colleague", email: `it-late-b-${mark}@x.test`, passwordHash: "x", tenantId } })).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  const lead = (o: object) => db.lead.create({ data: { tenantId, subject: "IT", status: "contacting", nextAction: "Call", assignedToId: me, nextDue: at(-1), ...o } });

  it("sales: everyone's open ones whose step has passed, exactly the late rows of the table", async () => {
    await lead({});
    await lead({ assignedToId: colleague });
    await lead({ assignedToId: null, status: "recall", recallDate: at(5) }); // paused until then, whatever its old step says
    await lead({ assignedToId: null, status: "recall", recallDate: at(-1), nextDue: at(5) }); // its day has come
    await lead({ nextDue: at(0, 10) }); // an hour ago, but nobody agreed it
    await lead({ nextDue: at(0, 0) }); // today, no hour: not late yet
    await lead({ nextDue: at(1) });
    await lead({ status: null }); // a deleted stage: open
    const moves = (...to: [string, string][]) => ({ create: to.map(([fromStatus, toStatus], i) => ({ tenantId, fromStatus, toStatus, event: "stage_changed", at: at(-9 + i) })) });
    await lead({ status: "recall", statusHistory: moves(["won", "recall"]) }); // paused after the yes: still a yes
    await lead({ status: "contacting", statusHistory: moves(["won", "recall"], ["recall", "qualified"]) }); // moved on since: open
    await lead({ status: "won", outcome: "won" });
    await lead({ status: "lost", outcome: "lost" });
    await lead({ tenantId: other, assignedToId: null });
    const { loadLeadRows } = await import("@/app/(app)/leads/table/load");
    const { inScope, parseQuery } = await import("@/app/(app)/leads/table/rows");
    const { isLate } = await import("./due");
    const shown = inScope((await loadLeadRows(tenantId)).rows, parseQuery({}), now).filter((r) => r.nextDue && isLate(r.nextDue, now));
    expect(shown).toHaveLength(5);
    expect((await lateCounts(tenantId, now))["/leads"]).toBe(5);
  });

  it("one rule for late: the menu, Sales, its dots, its cards, the customer's page and everyone's dashboard count the same opportunities", async () => {
    const own = current = (await db.tenant.create({ data: { name: "IT Late D", slug: `it-late-d-${Date.now()}` } })).id;
    const { id: companyId } = await db.company.create({ data: { tenantId: own, name: "IT Kft." } });
    const [passed, ahead, night] = [at(0, 10), at(0, 14), new Date("2026-03-10T23:34:00Z")]; // 11:00, 15:00 and 00:34 today
    const make = async (o: object, task?: { dueDate: Date } & Record<string, unknown>) => {
      const l = await lead({ tenantId: own, companyId, assignedToId: null, ...o });
      if (task) await db.task.create({ data: { tenantId: own, companyId, leadId: l.id, title: "Call: IT Kft.", type: "call", status: "created", ...task } });
      return l.id;
    };
    const agreed = { setMembership: [CALLBACK_TAG] }, rule = { setMembership: ["w2_lifecycle"] };
    const late = [
      await make({ nextDue: passed }, { dueDate: passed, ...agreed }), // the agreed hour has passed
      await make({ nextDue: at(0, 8), nextAction: "Helyszíni munka" }, { dueDate: at(0, 8), startsAt: at(0, 8), type: "meeting", title: "Munka: IT Kft." }), // so has that of a visit
      await make({ nextDue: at(-1) }, { dueDate: at(-1), ...rule }), // the opportunity and its call, both late: one thing to do
      await make({ status: "recall", recallDate: at(-2), nextDue: at(4) }), // to be taken up again two days ago
      await make({ nextDue: at(-20) }),
      await make({ nextDue: at(-1), nextAction: "Ajánlat összeállítása és kiküldése" }, { dueDate: ahead, ...agreed }), // an offer owed, and a call agreed for later today
    ];
    const today = [
      await make({ nextDue: passed }, { dueDate: passed, ...rule }), // a rule set the hour
      await make({ nextDue: night }, { dueDate: night, ...rule }),
      await make({ nextDue: passed }, { dueDate: passed, status: "done", ...agreed }), // that call was made
      await make({ nextDue: passed }, { dueDate: at(0, 9), status: "cancelled", ...agreed }),
      await make({ status: "recall", recallDate: passed, nextDue: at(-3) }),
    ];
    await make({ status: "recall", recallDate: at(5), nextDue: at(-3) }); // paused: its old step owes nothing
    const booked = await make({ nextDue: ahead }, { dueDate: ahead, ...agreed });
    await lead({ tenantId: other, assignedToId: null, nextDue: at(-1) }); // another business

    const { loadLeadRows } = await import("@/app/(app)/leads/table/load"), { inScope, parseQuery } = await import("@/app/(app)/leads/table/rows");
    const { weekOf } = await import("@/components/pipeline/week"), { loadCards } = await import("@/app/(app)/leads/board/load");
    const { DEFAULT_LEAD_STATUSES } = await import("@/lib/leads/statuses"), { DEFAULT_TRANSITIONS } = await import("@/lib/leads/lifecycle");
    const { opportunitiesOf } = await import("@/lib/opportunities/list"), { loadDashboard } = await import("@/app/(app)/_today/load");
    const { dueLabel, isLate } = await import("./due");
    const open = (await loadLeadRows(own, "open")).rows, sales = inScope(open, parseQuery({}), now);
    const lateOf = (rows: { id: number; nextDue: Date | string | null }[]) => rows.filter((r) => r.nextDue && isLate(new Date(r.nextDue), now)).map((r) => r.id).sort();
    const wanted = [...late].sort();
    expect(lateOf(sales)).toEqual(wanted);
    expect(inScope(open, parseQuery({ day: "late" }), now).map((r) => r.id).sort()).toEqual(wanted);
    expect(weekOf(sales.map((r) => r.nextDue), now)[0].count).toBe(late.length);
    expect(lateOf(await loadCards(own, sales, DEFAULT_LEAD_STATUSES, DEFAULT_TRANSITIONS, now))).toEqual(wanted);
    expect(lateOf(await opportunitiesOf(own, { companyId }))).toEqual(wanted);
    expect((await lateCounts(own, now))["/leads"]).toBe(late.length);

    const { needs, ...dash } = await loadDashboard(own, me, now, false, "all");
    const rows = [...(needs.next ? [needs.next] : []), ...needs.calls, ...needs.old, ...needs.booked, ...needs.also];
    expect(rows.filter((r) => r.late).map((r) => Number(r.key.slice(1))).sort()).toEqual(wanted);
    expect(dash.late).toBe(late.length);
    // Due today, and no hour that nobody agreed; the call agreed for later says its hour.
    for (const id of today) {
      expect(rows.find((r) => r.key === `l${id}`)).toMatchObject({ when: "today", late: false });
      expect(dueLabel(sales.find((r) => r.id === id)!.nextDue!, now).text).toBe("today");
    }
    expect(needs.booked.map((r) => [r.href.split("?")[0], r.when])).toEqual([[`/leads/${late[5]}`, "15:00"], [`/leads/${booked}`, "15:00"]]);
    current = tenantId;
  });

  it("tasks: everyone's open ones from before today, the visits of jobs too, no subtasks", async () => {
    const task = (o: object) => db.task.create({ data: { tenantId, title: "IT", status: "created", dueDate: at(-1), ...o } });
    const parent = await task({ assignedToId: me });
    await task({ assignedToId: colleague });
    await task({ dueDate: at(0, 8) }); // today, an hour that passed
    // An hour somebody agreed is late once it has passed.
    await task({ type: "call", dueDate: at(0, 8), setMembership: [CALLBACK_TAG] });
    await task({ type: "meeting", dueDate: at(0, 8), startsAt: at(0, 8) });
    await task({ type: "call", dueDate: at(0, 12), setMembership: [CALLBACK_TAG] }); // still ahead
    await task({ type: "call", dueDate: at(0, 8), setMembership: ["w2_lifecycle"] }); // an hour a rule gave it
    await task({ type: "call", dueDate: at(0, 0), setMembership: [CALLBACK_TAG] }); // today, no hour
    await task({ type: "meeting", dueDate: at(-1), startsAt: at(1) }); // moved to tomorrow
    await task({ type: "meeting" });
    await task({ status: "done" });
    await task({ parentTaskId: parent.id });
    await task({ tenantId: other });
    expect((await lateCounts(tenantId, now))["/tasks"]).toBe(5);
    const { loadTasks } = await import("@/app/(app)/tasks/load");
    expect((await loadTasks(tenantId, { view: "open", due: "late", owner: "" }, 1, now)).tasks).toHaveLength(5);
  });

  it("work: everyone's open jobs past their day", async () => {
    const { id: leadId } = await lead({ status: "won", outcome: "won", nextDue: null });
    const job = (o: object) => db.work.create({ data: { tenantId, leadId, title: "IT", kind: "service", netAmount: 1000, acceptedAt: at(-9), acceptedVia: "before", nextDue: at(-1), ...o } });
    await job({ assignedToId: me });
    await job({ assignedToId: colleague });
    await job({});
    await job({ nextDue: at(0, 0) });
    await job({ nextDue: null, doneAt: at(-3), invoicedAt: at(-3), paidAt: at(-2) });
    await job({ nextDue: at(20), invoicedAt: at(-9), paymentDue: at(-2) }); // an advance nobody paid: late before the work is done
    await job({ nextDue: at(20), invoicedAt: at(-9), paymentDue: at(3) });
    await job({ nextDue: at(20), invoicedAt: at(-9), paymentDue: at(-2), paidAt: at(-1) });
    const visit = async (startsAt: Date) => { const w = await job({ nextDue: at(-3) }); await db.task.create({ data: { tenantId, workId: w.id, type: "meeting", title: "IT visit", status: "created", dueDate: startsAt, startsAt } }); };
    await visit(at(0, 9)); await visit(at(0, 15)); // the hour of a visit counts, not the day planned before it
    expect((await lateCounts(tenantId, now))["/work"]).toBe(5);
    const { works } = await import("@/lib/work/read");
    const { isLate } = await import("./due");
    expect((await works(tenantId, {}, now)).filter((w) => w.due && isLate(w.due, now))).toHaveLength(5);
  });

  it("work: every late one of a large business, not the first 500", async () => {
    const big = (await db.tenant.create({ data: { name: "IT Late C", slug: `it-late-c-${Date.now()}` } })).id;
    const { id: leadId } = await lead({ tenantId: big, assignedToId: null, status: "won", outcome: "won", nextDue: null });
    await db.work.createMany({ data: Array.from({ length: 520 }, () => ({ tenantId: big, leadId, title: "IT", kind: "service", acceptedAt: at(-9), acceptedVia: "before", nextDue: at(-1) })) });
    const { works } = await import("@/lib/work/read");
    expect((await lateCounts(big, now))["/work"]).toBe(520);
    expect(await works(big, {}, now)).toHaveLength(520);
    await db.work.deleteMany({ where: { tenantId: big } });
  });

  it("another business has its own", async () => {
    expect(await lateCounts(other, now)).toEqual({ "/leads": 2, "/tasks": 1, "/work": 0 });
  });
});
