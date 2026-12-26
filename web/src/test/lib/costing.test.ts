import { describe, it, expect } from "vitest";
import { computeCostAmount } from "@/lib/tasks/costing";

describe("computeCostAmount", () => {
  it("multiplies quantity by unit rate, rounded to whole HUF", () => {
    expect(computeCostAmount(80, 300)).toBe(24000);
    expect(computeCostAmount(3.5, 8000)).toBe(28000);
    expect(computeCostAmount(2.337, 1000)).toBe(2337);
  });

  it("returns null when either input is missing", () => {
    expect(computeCostAmount(null, 300)).toBeNull();
    expect(computeCostAmount(80, null)).toBeNull();
    expect(computeCostAmount(undefined, undefined)).toBeNull();
  });

  it("returns null for non-finite input", () => {
    expect(computeCostAmount(NaN, 300)).toBeNull();
    expect(computeCostAmount(80, Infinity)).toBeNull();
  });

  it("treats a zero rate or quantity as a real 0 amount", () => {
    expect(computeCostAmount(0, 300)).toBe(0);
    expect(computeCostAmount(80, 0)).toBe(0);
  });
});
