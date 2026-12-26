import { describe, expect, it } from "vitest";
import { groupOf, profileOf, type CompanyData } from "./profile";

const co = (x: Partial<CompanyData>) => ({ ndtMethods: [], productAreas: [], materials: [], products: [], ...x }) as unknown as CompanyData;

describe("what a company is", () => {
  it("the group on its own record counts where nobody set one on the page", () => {
    expect(groupOf(co({ accountType: "Lead" }), "account_type")).toEqual({ value: "Lead", label: null });
    expect(groupOf(co({ teaorCode: "2511", teaorDescription: "Fémszerkezet" }), "teaor")).toEqual({ value: "2511", label: "Fémszerkezet" });
    expect(groupOf(co({ industryCode: null, industryEn: "Steel" }), "industry")).toEqual({ value: "Steel", label: "Steel" });
    expect(groupOf(co({ warmth: null }), "warmth")).toBeNull();
  });
  it("only what research found is told", () => {
    expect(profileOf(co({ materials: ["Fe", "X"], hasInternalLab: false, siteCity: "Győr" }))).toEqual([["Site", "Győr"], ["Materials", "Steel, X"], ["Own lab", "No"]]);
  });
});
