import { describe, expect, it } from "vitest";
import { DAILY, MORE, isOn } from "./nav-items";

describe("menu", () => {
  it("shows five daily screens and keeps every other old one under Továbbiak", () => {
    expect(DAILY.map((d) => d.href)).toEqual(["/", "/leads", "/companies", "/quotes", "/tasks"]);
    expect(MORE.map((d) => d.href).sort()).toEqual([
      "/analytics", "/deals", "/import", "/invoices", "/marketing", "/overview", "/patchnotes", "/rate-card", "/reports/weekly", "/settings",
    ]);
  });
  it.each([
    ["/", "Ma"], ["/leads/12", "Leadek"], ["/persons/3", "Ügyfelek"], ["/companies/past", "Ügyfelek"], ["/campaigns/x", "Marketing"], ["/deals/setup", "Munkák"],
  ])("%s lights up only %s", (path, label) => {
    expect([...DAILY, ...MORE].filter((i) => isOn(path, i)).map((i) => i.label)).toEqual([label]);
  });
});
