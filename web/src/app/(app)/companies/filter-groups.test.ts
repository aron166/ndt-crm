import { describe, expect, it } from "vitest";
import { activeChips, valuesOf, without, type CompanyFacets } from "./filter-groups";

const facets: CompanyFacets = { industry: [{ value: "F", label: "Construction" }], teaor: [], county: [], warmth: [], accountType: [], status: [], pipelineStatus: [{ value: "5", label: "Wants it" }] };

describe("company filters in the address", () => {
  it("each value that is on can be named and taken off; an unknown one goes by its own name", () => {
    expect(activeChips({ industry: ["F", "X"], pipelineStatus: ["5"], includeFA: true, search: "minta" }, facets).map((c) => c.label)).toEqual(["Construction", "X", "Wants it", "With companies in liquidation"]);
  });

  it("one value goes, the others and the rest of the address stay, the page starts again", () => {
    expect(without("county=Pest,Vas&search=a&page=3", { param: "county", value: "Pest", label: "" })).toBe("search=a&county=Vas");
    expect(without("county=Pest&county=Vas", { param: "county", value: "Pest", label: "" })).toBe("county=Vas");
    expect(without("fa=1&search=a", { param: "fa", label: "" })).toBe("search=a");
  });

  it("reads repeated and comma lists alike", () => {
    expect(valuesOf(new URLSearchParams("a=1,2&a=3&a="), "a")).toEqual(["1", "2", "3"]);
  });
});
