import { describe, expect, it } from "vitest";
import { planOf, stepWhen, STEP_KEYS } from "./steps";

const now = new Date("2026-12-26T11:00:00Z"); // noon in Budapest
const step = (due: string) => ({ title: "Call", due: new Date(due) });

describe("when the next step of a company falls", () => {
  it("late after its hour, or the day after when it has none; then seven days with today; then later; else none", () => {
    const when = (due: string) => stepWhen(step(due), now);
    expect([when("2026-12-25T00:00:00Z"), when("2026-12-26T10:00:00Z")]).toEqual(["late", "late"]);
    expect([when("2026-12-26T00:00:00Z"), when("2026-12-26T15:00:00Z"), when("2027-01-01T20:00:00Z")]).toEqual(["week", "week", "week"]);
    expect(when("2027-01-02T00:00:00Z")).toBe("later");
    expect(stepWhen(undefined, now)).toBe("none");
  });
});

describe("the companies of one part of the band", () => {
  const steps = new Map([[1, step("2027-01-20T00:00:00Z")], [2, step("2026-12-24T00:00:00Z")], [3, step("2026-12-22T00:00:00Z")], [4, step("2026-12-28T00:00:00Z")]]);
  const ids = [5, 4, 3, 2, 1];

  it("counts every company once, and each part lists exactly what it counts", () => {
    const { counts } = planOf(ids, steps, now, null);
    expect(counts).toEqual({ late: 2, week: 1, later: 1, none: 1 });
    for (const key of STEP_KEYS) expect(planOf(ids, steps, now, key).ids).toHaveLength(counts[key]);
  });
  it("the longest late stands first; without a part the order of the list stays", () => {
    expect(planOf(ids, steps, now, "late").ids).toEqual([3, 2]);
    expect(planOf(ids, steps, now, null).ids).toEqual(ids);
    expect(planOf(ids, steps, now, "week").oldest).toBe(3);
    expect(planOf([4], steps, now, null).oldest).toBeNull();
  });
});
