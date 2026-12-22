import { beforeEach, describe, expect, it, vi } from "vitest";

const groupBy = vi.fn();
vi.mock("@/lib/db", () => ({ db: { lead: { groupBy: (...a: unknown[]) => groupBy(...a) } } }));

import { getStageCounts, queueWhere, stageWhere } from "./queue-data";

const KNOWN = ["new", "contacting", "won"];

describe("sale line", () => {
  beforeEach(() => groupBy.mockReset());
  it("counts a lead without a stage, or with a deleted one, at the first stage", async () => {
    groupBy.mockResolvedValue([
      { status: "new", _count: { _all: 2 } }, { status: null, _count: { _all: 1 } },
      { status: "gone", _count: { _all: 3 } }, { status: "contacting", _count: { _all: 4 } },
    ]);
    expect(await getStageCounts(7, "new", KNOWN)).toEqual({ new: 6, contacting: 4 });
    expect(groupBy.mock.calls[0][0].where).toEqual(queueWhere(7, 1)); // same leads, tenant and owner as the list
  });
  it("the list under a stage shows the same leads the line counted", () => {
    expect(stageWhere("contacting", "new", KNOWN)).toEqual({ status: "contacting" });
    expect(stageWhere("new", "new", KNOWN)).toEqual({ OR: [{ status: "new" }, { status: null }, { status: { notIn: KNOWN } }] });
  });
});
