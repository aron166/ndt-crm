import { describe, expect, it } from "vitest";
import { planOf } from "./plan";

const day = { groups: [5], checks: 0, offers: 2, events: 5 };

describe("what stands in which column", () => {
  it("a full day keeps the days, the offers and the events beside the list", () => {
    expect(planOf({ ...day, groups: [8, 4] })).toBe("beside");
  });
  it("a normal day with a short list takes the offers under it", () => {
    expect(planOf(day)).toBe("offers");
  });
  it("a quiet day takes the coming days under it, the longer part", () => {
    expect(planOf({ ...day, groups: [] })).toBe("days");
    expect(planOf({ ...day, groups: [1] })).toBe("days");
  });
  it("without offers there is only the days to move", () => {
    expect(planOf({ ...day, offers: 0, groups: [2] })).toBe("days");
  });
  it("a small difference moves nothing", () => {
    expect(planOf({ groups: [5], checks: 1, offers: 0, events: 4 })).toBe("beside");
  });
});
