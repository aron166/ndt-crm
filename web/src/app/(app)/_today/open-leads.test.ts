import { expect, it } from "vitest";
import { pipelineOf } from "./open-leads";

it("counts and sums every stage; one without a price is counted, not summed", () => {
  const p = pipelineOf([{ kind: "new", value: null }, { kind: "offer", value: 100 }, { kind: "offer", value: 50 }]);
  expect(p).toMatchObject({ count: 3, priced: 2, sum: 150 });
  expect(p.stages).toEqual([{ kind: "new", count: 1, value: 0 }, { kind: "working", count: 0, value: 0 }, { kind: "qualified", count: 0, value: 0 }, { kind: "offer", count: 2, value: 150 }]);
});
