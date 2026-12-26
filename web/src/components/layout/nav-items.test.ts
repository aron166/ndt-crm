import { describe, expect, it } from "vitest";
import { MORE, ROOMS, lateIn, listName, placeOf } from "./nav-items";

const SALES = ROOMS.find((r) => r.key === "sales")!;

describe("menu", () => {
  it("has five rooms in the order of a day, then the rest, and keeps every address", () => {
    expect(ROOMS.map((r) => r.label)).toEqual(["Dashboard", "Sales", "Tasks", "Work", "Finance"]);
    expect(MORE.map((r) => r.label)).toEqual(["Marketing", "Report", "Import", "What's new", "Settings"]);
    expect([...ROOMS, ...MORE].flatMap((r) => r.tabs).map((t) => t.href).sort()).toEqual([
      "/", "/campaigns", "/companies", "/companies/past", "/import", "/invoices", "/leads", "/marketing", "/marketing/decisions", "/marketing/live",
      "/patchnotes", "/persons", "/quotes", "/reports/weekly", "/settings/issuer", "/settings/profile", "/settings/sales", "/settings/suppressions",
      "/settings?tab=apikeys", "/settings?tab=integrations", "/tasks", "/work",
    ]);
  });

  it.each([
    ["/", "Dashboard", "Dashboard"], ["/leads/12", "Sales", "Pipeline"], ["/quotes/2", "Sales", "Offers"], ["/companies/7", "Sales", "Companies"], ["/persons/3", "Sales", "People"],
    ["/work", "Work", "Work"], ["/work/5/signoff", "Work", "Work"], ["/invoices", "Finance", "Finance"], ["/campaigns/x", "Marketing", "Campaigns"], ["/marketing/4", "Marketing", "Content"],
  ])("%s is in %s, %s", (path, room, tab) => {
    const p = placeOf(path);
    expect([p?.room.label, p?.tab.label]).toEqual([room, tab]);
  });

  it("the longest address wins", () => {
    expect(placeOf("/companies/past")?.tab.label).toBe("Past customers");
    expect(placeOf("/marketing/decisions")?.tab.label).toBe("Decisions");
    expect(placeOf("/settings/issuer")?.tab.label).toBe("Issuer");
  });

  it("tasks are a room of their own", () => {
    expect(placeOf("/tasks")?.room.label).toBe("Tasks");
    expect(placeOf("/tasks/4")?.room.label).toBe("Tasks");
  });

  it("a tab that is a filter is met by its whole address, any other filter by the page", () => {
    expect(placeOf("/settings?tab=apikeys")?.tab.label).toBe("API keys");
    expect(placeOf("/leads?view=board")?.tab.label).toBe("Pipeline");
  });

  it("Settings opens on the rules, and the old address still has its place", () => {
    expect(MORE.find((r) => r.key === "settings")!.tabs[0]).toEqual({ href: "/settings/sales", label: "Rules and fields" });
    expect(placeOf("/settings")?.room.label).toBe("Settings");
    expect(placeOf("/settings?gcal=ok")?.tab.label).toBe("Integrations"); // what Google answered stands there
  });

  it("an unknown address has no place", () => expect(placeOf("/login")).toBeNull());

  it("a breadcrumb names the list: the first one goes by the name of its room", () => {
    expect(listName(placeOf("/leads/1")!)).toBe("Sales");
    expect(listName(placeOf("/companies/1")!)).toBe("Companies");
    expect(listName(placeOf("/work/1")!)).toBe("Work");
  });

  it("counts what is late over every list of a room", () => {
    expect(lateIn(SALES, { "/leads": 4, "/quotes": 2, "/tasks": 9 })).toBe(6);
    expect(lateIn(SALES, {})).toBe(0);
  });
});
