import { describe, expect, it } from "vitest";
import { sumOf, sumText, unpricedText } from "./sums";

const of = (...nets: (number | null)[]) => sumOf(nets.map((net) => ({ net })));

describe("a sum of jobs says when it is not the whole sum", () => {
  it.each([
    ["all priced", of(1_000_000, 200_000), "1.2M", null],
    ["one has no price yet", of(1_000_000, null), "1M", "1 without a price"],
    ["none has one", of(null, null), "No price", null],
    ["no job at all", of(), "0", null],
  ])("%s", (_name, sum, text, note) => expect([sumText(sum), unpricedText(sum)]).toEqual([text, note]));
});
