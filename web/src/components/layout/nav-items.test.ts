import { describe, expect, it } from "vitest";
import { MORE, ROOMS, isOn, placeOf } from "./nav-items";

describe("menu", () => {
  it("has four rooms and keeps every other screen under More", () => {
    expect(ROOMS.map((r) => r.label)).toEqual(["Today", "Sales", "Work", "Finance"]);
    // Every screen of the old menu is still one or two taps away.
    expect([...ROOMS.flatMap((r) => r.tabs), ...MORE].map((i) => i.href).sort()).toEqual([
      "/", "/analytics", "/companies", "/companies/past", "/deals", "/import", "/invoices", "/leads", "/marketing",
      "/overview", "/patchnotes", "/persons", "/quotes", "/rate-card", "/reports/weekly", "/settings", "/tasks", "/work",
    ]);
  });
  it.each([
    ["/", "Today", "Calls"], ["/tasks/4", "Today", "Tasks"], ["/leads/12", "Sales", "Pipeline"], ["/persons/3", "Sales", "People"],
    ["/companies/7", "Sales", "Companies"], ["/companies/past", "Sales", "Past clients"], ["/work", "Work", "Jobs"], ["/work/5/signoff", "Work", "Jobs"], ["/quotes/2", "Sales", "Offers"], ["/rate-card", "Finance", "Rates"],
  ])("%s is in %s, %s", (path, room, tab) => {
    const p = placeOf(path);
    expect([p?.room.label, p?.tab.label]).toEqual([room, tab]);
    expect(MORE.some((m) => isOn(path, m))).toBe(false);
  });
  it("the old board of jobs waits under More", () => {
    expect(placeOf("/deals/setup")).toBeNull();
    expect(MORE.filter((m) => isOn("/deals/setup", m)).map((m) => m.label)).toEqual(["Old job board"]);
  });
  it("a page outside the rooms belongs to no room", () => {
    expect(placeOf("/settings/issuer")).toBeNull();
    expect(MORE.filter((m) => isOn("/campaigns/x", m)).map((m) => m.label)).toEqual(["Marketing"]);
  });
});
