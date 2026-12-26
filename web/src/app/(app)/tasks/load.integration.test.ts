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

  it("a page past the end is the last page, and the board has the same tasks", async () => {
    expect(await load.loadTasks(tenantId, { view: "open", due: null, owner: "" }, 9, now)).toMatchObject({ page: 1, total: 4 });
    expect(await load.loadBoard(tenantId)).toHaveLength(6);
  });
});
