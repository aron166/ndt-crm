import { describe, expect, it } from "vitest";
import { sourceRows } from "./source-rows";

const lead = { sourceApp: "landing", source: "web", campaign: null, outcome: "open", lostReason: null, customFields: null, callTypeCounts: [] };

describe("where an opportunity came from", () => {
  it("one name for the door, what the sender called it beside it, and nothing empty", () => {
    expect(sourceRows(lead)).toEqual([{ label: "Source", value: "Website", hint: "Sent as web, landing" }]);
    expect(sourceRows({ ...lead, source: "phone", sourceApp: null })).toEqual([{ label: "Source", value: "Phone" }]);
  });
  it("the reason of a lost one, the marketing fields and the kinds of calls", () => {
    const rows = sourceRows({ ...lead, outcome: "lost", lostReason: "price", customFields: { utm_term: "beton", other: 1 }, callTypeCounts: [{ callType: null, count: 2 }] });
    expect(rows.map((r) => r.label)).toEqual(["Source", "Lost because", "Ad term"]);
    expect(rows[2].value).toBe("beton");
  });
});
