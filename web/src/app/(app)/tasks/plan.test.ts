import { describe, expect, it } from "vitest";
import { planTasks, readView, type TaskAsk, type TaskMark } from "./plan";

const now = new Date("2026-12-26T10:00:00Z");
const anna = { id: 1, name: "Minta Anna" }, bela = { id: 2, name: "Minta Béla" };
const t = (id: number, due: string | null, over: Partial<TaskMark> = {}): TaskMark => ({ id, dueDate: due ? new Date(due) : null, status: "created", completedAt: null, owner: anna, ...over });
const all = [
  t(1, null), t(2, "2026-12-26T13:00:00Z"), t(3, "2026-12-20"), t(4, "2027-03-01"), t(5, "2026-12-28", { status: "in_progress", owner: bela }), t(6, "2026-12-26T08:00:00Z", { owner: null }),
  t(7, "2026-12-26", { status: "done", completedAt: new Date("2026-12-26T09:00:00Z") }), t(8, "2026-12-01", { status: "done", completedAt: new Date("2026-12-24T09:00:00Z") }), t(9, "2026-12-01", { status: "cancelled" }),
];
const plan = (ask: Partial<TaskAsk> = {}) => planTasks(all, { view: "open", due: null, owner: "", ...ask }, now);

describe("the tasks a page shows", () => {
  it("open ones day by day, those without a date last", () => {
    expect(plan().ids).toEqual([3, 6, 2, 5, 4, 1]);
    expect(plan().groups).toEqual({ late: 1, today: 2, "2026-12-28": 1, later: 1, none: 1 });
  });

  it("every view shows as many as its count says", () => {
    const { counts } = plan();
    expect(counts).toEqual({ open: 6, week: 3, done: 2, all: 9, late: 1 });
    expect(plan({ due: "week" }).ids).toHaveLength(counts.week);
    expect(plan({ due: "late" }).ids).toEqual([3]);
    expect(plan({ view: "done" }).ids).toEqual([7, 8]);
    expect(plan({ view: "all" }).ids).toHaveLength(counts.all);
    expect(plan({ view: "all" }).ids.at(-1)).toBe(9);
  });

  it("an owner narrows the list and all its counts; the choice of owners stays whole", () => {
    expect(plan({ owner: "2" })).toMatchObject({ ids: [5], counts: { open: 1, all: 1 } });
    expect(plan({ owner: "none" }).ids).toEqual([6]);
    expect(plan({ owner: "2" }).owners.map((o) => o.label)).toEqual(["Minta Anna", "Minta Béla"]);
  });

  it("an unknown status is the open list", () => {
    expect([readView("done"), readView("x"), readView(undefined)]).toEqual(["done", "open", "open"]);
  });
});
