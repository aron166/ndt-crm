import { describe, expect, it } from "vitest";
import { planOf } from "./plan";

const day = { groups: [5], checks: 0, side: 7 };

describe("where the coming days stand", () => {
  it("a short or an empty list leaves room: the days are a week under it", () => {
    for (const groups of [[5], [3, 1], [1], []]) expect(planOf({ ...day, groups })).toBe("week");
  });
  it("a long list keeps them beside it, one line a day", () => {
    expect(planOf({ ...day, groups: [6, 3] })).toBe("beside");
    expect(planOf({ ...day, groups: [2], checks: 3 })).toBe("beside");
  });
  it("beside, too, when nothing else would stand there", () => {
    expect(planOf({ ...day, side: 0 })).toBe("beside");
  });
});
