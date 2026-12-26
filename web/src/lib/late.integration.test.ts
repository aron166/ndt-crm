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
    await lead({ assignedToId: null, status: "recall", recallDate: at(5) }); // paused, still on the open list with its old step
    await lead({ nextDue: at(0, 10) }); // an hour ago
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
    expect(shown).toHaveLength(6);
    expect((await lateCounts(tenantId, now))["/leads"]).toBe(6);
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
    expect(await lateCounts(other, now)).toEqual({ "/leads": 1, "/tasks": 1, "/work": 0 });
  });
});
