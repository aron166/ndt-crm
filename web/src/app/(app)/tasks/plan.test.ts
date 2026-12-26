import { describe, expect, it } from "vitest";
import { ownerId } from "@/lib/whose";
import { planTasks, readView, type TaskAsk, type TaskMark } from "./plan";

const now = new Date("2026-12-26T10:00:00Z");
const anna = 1, bela = 2;
const t = (id: number, due: string | null, over: Partial<TaskMark> = {}): TaskMark => ({ id, type: "internal", dueDate: due ? new Date(due) : null, status: "created", assignedToId: anna, ...over });
const live = [
  t(1, null), t(2, "2026-12-26T13:00:00Z"), t(3, "2026-12-20"), t(4, "2027-03-01"), t(5, "2026-12-28", { status: "in_progress", assignedToId: bela }), t(6, "2026-12-26T08:00:00Z", { assignedToId: null }),
];
const over = { done: 2, cancelled: 1 };
const plan = (ask: Partial<TaskAsk> = {}, page = 1, size = 100, tasks = live) => planTasks(tasks, over, { view: "open", due: null, owner: "", ...ask }, now, page, size);

describe("the tasks a page shows", () => {
  it("open ones day by day, those without a date last", () => {
    expect(plan().ids).toEqual([3, 6, 2, 5, 4, 1]);
    expect(plan().groups).toEqual({ late: 1, today: 2, "2026-12-28": 1, later: 1, none: 1 });
  });

  it("every view shows as many as its count says", () => {
    const { counts } = plan();
    expect(counts).toEqual({ open: 6, week: 3, done: 2, all: 9, late: 1 });
    expect(plan().total).toBe(counts.open);
    expect(plan({ due: "week" }).ids).toHaveLength(counts.week);
    expect(plan({ due: "late" }).ids).toEqual([3]);
    expect(plan({ view: "done" })).toMatchObject({ ids: [], total: counts.done, done: { skip: 0, take: 2 }, groups: { done: 2 } });
    expect(plan({ view: "all" })).toMatchObject({ total: counts.all, done: { skip: 0, take: 2 }, cancelled: { skip: 0, take: 1 } });
  });

  it("the columns of the board hold what the views count", () => {
    const { columns, counts } = plan();
    expect(columns).toEqual({ created: 5, in_progress: 1, done: 2, cancelled: 0 });
    expect(columns.created + columns.in_progress).toBe(counts.open);
    expect(plan({ due: "late" }).columns).toEqual({ created: 1, in_progress: 0, done: 0, cancelled: 0 });
    expect(plan({ view: "all" }).columns.cancelled).toBe(1);
  });

  it("what is over begins on the page where the open ones end", () => {
    expect(plan({ view: "all" }, 1, 4)).toMatchObject({ ids: [3, 6, 2, 5], done: { take: 0 }, cancelled: { take: 0 } });
    expect(plan({ view: "all" }, 2, 4)).toMatchObject({ ids: [4, 1], done: { skip: 0, take: 2 }, cancelled: { take: 0 } });
    expect(plan({ view: "all" }, 7, 4)).toMatchObject({ page: 3, ids: [], cancelled: { skip: 0, take: 1 } });
  });

  it("an owner narrows the list and its counts", () => {
    expect(plan({ owner: "2" })).toMatchObject({ ids: [5], counts: { open: 1 } });
    expect(plan({ owner: "none" }).ids).toEqual([6]);
    expect(plan({ owner: "x" }).ids).toEqual([]);
    expect(["", "none", "2", "x"].map(ownerId)).toEqual([undefined, null, 2, -1]);
  });

  it("a call back whose hour has passed is late, a planned one is not", () => {
    const eight = "2026-12-26T07:00:00Z";
    expect(plan({ due: "late" }, 1, 100, [t(1, eight, { type: "call", setMembership: ["callback"] }), t(2, eight, { type: "call" })]).ids).toEqual([1]);
  });

  it("an unknown status is the open list", () => {
    expect([readView("done"), readView("x"), readView(undefined)]).toEqual(["done", "open", "open"]);
  });
});
