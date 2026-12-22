import { describe, expect, it } from "vitest";
import { MORE, ROOMS, isOn, placeOf } from "./nav-items";

describe("menu", () => {
  it("has three rooms and keeps every other screen under Továbbiak", () => {
    expect(ROOMS.map((r) => r.label)).toEqual(["Ma", "Ügyfelek", "Pénz"]);
    // Every screen of the old menu is still one or two taps away.
    expect([...ROOMS.flatMap((r) => r.tabs), ...MORE].map((i) => i.href).sort()).toEqual([
      "/", "/analytics", "/companies", "/companies/past", "/deals", "/import", "/invoices", "/leads", "/marketing",
      "/overview", "/patchnotes", "/persons", "/quotes", "/rate-card", "/reports/weekly", "/settings", "/tasks",
    ]);
  });
  it.each([
    ["/", "Ma", "Hívások"], ["/tasks/4", "Ma", "Feladatok"], ["/leads/12", "Ügyfelek", "Leadek"], ["/persons/3", "Ügyfelek", "Személyek"],
    ["/companies/7", "Ügyfelek", "Cégek"], ["/companies/past", "Ügyfelek", "Régi ügyfelek"], ["/deals/setup", "Pénz", "Munkák"], ["/quotes/2", "Pénz", "Ajánlatok"],
  ])("%s is in %s, %s", (path, room, tab) => {
    const p = placeOf(path);
    expect([p?.room.label, p?.tab.label]).toEqual([room, tab]);
    expect(MORE.some((m) => isOn(path, m))).toBe(false);
  });
  it("a page outside the rooms belongs to no room", () => {
    expect(placeOf("/settings/issuer")).toBeNull();
    expect(MORE.filter((m) => isOn("/campaigns/x", m)).map((m) => m.label)).toEqual(["Marketing"]);
  });
});
