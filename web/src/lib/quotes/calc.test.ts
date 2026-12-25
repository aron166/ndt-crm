import { describe, it, expect } from "vitest";
import { discountAmount, discountLabel } from "./calc";

describe("discount of an old offer", () => {
  it("a percent and a fixed amount, in whole forints", () => {
    expect(discountAmount({ type: "percent", value: 10 }, 100000)).toBe(10000);
    expect(discountAmount({ type: "percent", value: 27 }, 333)).toBe(90); // 89.91
    expect(discountAmount({ type: "amount", value: 25000 }, 100000)).toBe(25000);
    expect(discountAmount(null, 100000)).toBe(0);
  });
  it("never takes more than the lines are worth", () => {
    expect(discountAmount({ type: "amount", value: 500000 }, 100000)).toBe(100000);
    expect(discountAmount({ type: "percent", value: 150 }, 100000)).toBe(100000);
  });
  it("labels the line with the percent or the plain label", () => {
    expect(discountLabel({ type: "percent", value: 10 })).toBe("Kedvezmény (10%)");
    expect(discountLabel({ type: "amount", value: 5000, label: "Törzsvásárlói kedvezmény" })).toBe("Törzsvásárlói kedvezmény");
  });
});
