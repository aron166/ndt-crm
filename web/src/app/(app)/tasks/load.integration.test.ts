// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** The task list on a real database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const now = new Date("2026-03-11T11:00:00Z");
const at = (days: number, hour = 9) => new Date(Date.UTC(2026, 2, 11 + days, hour));

describe.skipIf(!enabled)("the task list (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"], load: typeof import("./load"), tenantId: number, other: number, late: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    load = await import("./load");
    const mark = Date.now();
    tenantId = (await db.tenant.create({ data: { name: "IT Tasks", slug: `it-tasks-${mark}` } })).id;
    other = (await db.tenant.create({ data: { name: "IT Tasks B", slug: `it-tasks-b-${mark}` } })).id;
    const task = (o: object) => db.task.create({ data: { tenantId, title: "IT", status: "created", dueDate: at(0), ...o } });
    late = (await task({ dueDate: at(-1) })).id;
    await task({ parentTaskId: late, dueDate: at(-1) });
    await task({}); await task({ dueDate: at(2) }); await task({ dueDate: null });
    await task({ status: "done", completedAt: at(-1) }); await task({ status: "cancelled" });
    await task({ tenantId: other, dueDate: at(-1) });
  });
  afterAll(async () => { await db?.$disconnect(); });
  const list = (view: "open" | "done" | "all", due: string | null = null) => load.loadTasks(tenantId, { view, due, owner: "" }, 1, now);

  it("shows this business's own tasks, and as many as every count says", async () => {
    const open = await list("open");
    expect(open.counts).toEqual({ open: 4, week: 2, done: 1, all: 6, late: 1 });
    expect(open.tasks).toHaveLength(4);
    expect((await list("open", "late")).tasks.map((t) => t.id)).toEqual([late]);
    expect((await list("all")).tasks).toHaveLength(6);
    const { lateCounts } = await import("@/lib/late");
    expect((await lateCounts(tenantId, now))["/tasks"]).toBe(open.counts.late);
  });

  it("a page past the end is the last page, and what is done stands ready for the board", async () => {
    expect(await load.loadTasks(tenantId, { view: "open", due: null, owner: "" }, 9, now)).toMatchObject({ page: 1, total: 4 });
    expect((await load.newestDone(tenantId, "")).map((t) => t.status)).toEqual(["done"]);
  });

  it("everything a business ever did: counted in the database, the last one first, page by page", async () => {
    const big = (await db.tenant.create({ data: { name: "IT Tasks C", slug: `it-tasks-c-${Date.now()}` } })).id;
    const { id: me } = await db.user.create({ data: { name: "IT Done", email: `it-tasks-${Date.now()}@x.test`, passwordHash: "x", tenantId: big } });
    const many = (n: number, o: (i: number) => object) => db.task.createMany({ data: Array.from({ length: n }, (_, i) => ({ tenantId: big, title: `IT ${i}`, status: "created", ...o(i) })) });
    await many(30, () => ({ dueDate: at(1) }));
    await many(250, (i) => ({ status: "done", completedAt: at(-i - 1), assignedToId: i < 5 ? me : null }));
    await many(20, () => ({ status: "cancelled" }));
    const ask = (view: "open" | "done" | "all", page: number, owner = "") => load.loadTasks(big, { view, due: null, owner }, page, now);
    const first = await ask("done", 1), last = await ask("done", 3);
    expect(first).toMatchObject({ total: 250, counts: { open: 30, done: 250, all: 300 }, groups: { done: 250 }, owners: [{ value: String(me), label: "IT Done" }] });
    expect([first.tasks.length, first.tasks[0].completedAt, last.tasks.length, last.tasks.at(-1)!.completedAt]).toEqual([100, at(-1), 50, at(-250)]);
    const all = [...(await ask("all", 1)).tasks, ...(await ask("all", 2)).tasks, ...(await ask("all", 3)).tasks];
    expect([all.length, new Set(all.map((t) => t.id)).size, all[0].status, all[30].status, all.at(-1)!.status]).toEqual([300, 300, "created", "done", "cancelled"]);
    expect(await ask("done", 1, String(me))).toMatchObject({ total: 5, counts: { open: 0, done: 5, all: 5 } });
    await db.task.deleteMany({ where: { tenantId: big } });
  });
});
