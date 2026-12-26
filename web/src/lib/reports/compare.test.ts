import { describe, expect, it } from "vitest";
import { emptyRevenue } from "@/lib/campaigns/analytics";
import { change, compareReports, moneyBy, windowBefore, wonDays, wonOf } from "./compare";
import { summarizeTierA, type WeeklyReport } from "./weekly";

const names = { source: (k: string | null) => ({ web: "Website", web_form: "Website", telefon: "Phone" })[k ?? ""] ?? "Unknown", outcome: (k: string) => `call ${k}`, stage: (k: string) => k.toUpperCase() };
const report = (over: Partial<WeeklyReport> = {}): WeeklyReport => ({
  from: new Date(0), to: new Date(1), leadsBySourceTier: [], leadsTotal: 0, tierA: summarizeTierA([]), callOutcomes: [], callsTotal: 0,
  demos: { booked: 0, scheduled: 0, held: 0 }, stageTransitions: [], suppression: { added: 0, draftsCancelled: 0 }, topCompanies: [], revenue: emptyRevenue(), wonAt: [], ...over,
});

describe("windowBefore", () => {
  it("is as long as the period and ends where it begins", () => {
    const w = windowBefore({ from: new Date("2026-12-08T10:00:00Z"), to: new Date("2026-12-15T10:00:00Z") });
    expect([w.from.toISOString(), w.to.toISOString()]).toEqual(["2026-12-01T10:00:00.000Z", "2026-12-08T10:00:00.000Z"]);
  });
});

describe("compareReports", () => {
  it("puts both periods in one row and adds up two sources with the same name", () => {
    const g = compareReports(
      report({ leadsBySourceTier: [{ source: "web", tier: null, count: 2 }, { source: "web_form", tier: null, count: 3 }, { source: "telefon", tier: "A", count: 1 }] }),
      report({ leadsBySourceTier: [{ source: "web", tier: null, count: 4 }, { source: null, tier: null, count: 1 }] }), names);
    expect(g.find((x) => x.key === "sources")!.rows.map((r) => [r.label, r.about, r.now, r.before])).toEqual([
      ["Website", undefined, 5, 4], ["Phone", "tier A", 1, 0], ["Unknown", undefined, 0, 1],
    ]);
  });
  it("names a move between stages in words", () => {
    const g = compareReports(report({ stageTransitions: [{ from: "new", to: "contacting", count: 3 }, { from: null, to: "new", count: 1 }] }), report(), names);
    expect(g.find((x) => x.key === "stages")!.rows.map((r) => r.label)).toEqual(["NEW to CONTACTING", "New to NEW"]);
  });
  it("leaves out every row and every group with nothing in both periods, and keeps one that fell to nothing", () => {
    expect(compareReports(report(), report(), names)).toEqual([]);
    const g = compareReports(report({ callsTotal: 4 }), report({ demos: { booked: 2, scheduled: 0, held: 0 } }), names);
    expect(g.map((x) => [x.key, x.rows.map((r) => [r.key, r.now, r.before])])).toEqual([["work", [["calls", 4, 0], ["booked", 0, 2]]]]);
  });
  it("counts opportunities, in the word the app has for them", () => {
    const g = compareReports(report({ leadsTotal: 2, tierA: { ...summarizeTierA([]), total: 1 }, leadsBySourceTier: [{ source: "web", tier: "A", count: 2 }] }), report(), names);
    expect([g.flatMap((x) => x.rows).find((r) => r.key === "leads")?.label, g.flatMap((x) => x.rows).find((r) => r.key === "a-total")?.label, g.find((x) => x.key === "sources")?.label])
      .toEqual(["New opportunities", "Tier A opportunities", "New opportunities by source"]);
  });
  it("shows no number twice", () => {
    const keys = compareReports(report({ callOutcomes: [{ outcome: "x", count: 1 }], suppression: { added: 1, draftsCancelled: 0 } }), report(), names).flatMap((g) => g.rows.map((r) => r.key));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("change", () => {
  it("is the difference, or nothing where a side has no number", () => {
    expect(change({ now: 5, before: 7 })).toBe(-2);
    expect(change({ now: 30, before: null })).toBeNull();
  });
});

describe("moneyBy", () => {
  const cell = { leads: 1, converted: 1, convertedValue: 500, won: 2, wonValue: 400, otherCurrency: 0 };
  const seg = { source: names.source, segment: (k: string) => `Segment ${k}` };
  const none = { ...cell, won: 0, wonValue: 0 };
  it("lists a cut that knows a name, drops one that only says unknown, and says channel and source once", () => {
    const r = { ...emptyRevenue(), total: cell, byChannel: [{ key: "web", ...cell }], bySource: [{ key: "telefon", ...cell }], byOrigin: [{ key: "web", ...cell }, { key: null, ...cell }, { key: "telefon", ...none }], byCampaign: [{ key: null, ...cell }], bySegment: [{ key: "A", ...cell }] };
    expect(moneyBy(r, seg).map((l) => [l.by, l.label, l.won, l.wonValue])).toEqual([["source", "Website", 2, 400], ["source", "Unknown", 2, 400], ["segment", "Segment A", 2, 400]]);
  });
  it("two keys with the same name are one line", () => {
    const r = { ...emptyRevenue(), byOrigin: [{ key: "web", ...cell }, { key: "web_form", ...cell }] };
    expect(moneyBy(r, seg).map((l) => [l.label, l.won, l.wonValue])).toEqual([["Website", 4, 800]]);
  });
  it("is empty when nothing was won", () => expect(moneyBy(emptyRevenue(), seg)).toEqual([]));
});

describe("what was won", () => {
  const won = (n: number, value: number) => report({ revenue: { ...emptyRevenue(), total: { leads: n, converted: n, convertedValue: value, won: n, wonValue: value, otherCurrency: 0 } } });
  it("says the change against the period before in words", () => {
    expect(wonOf(won(3, 900_000), won(1, 300_000), 7)).toEqual({ value: 900_000, count: 3, change: "600k Ft more than the 7 days before" });
    expect(wonOf(won(1, 300_000), won(3, 900_000), 28).change).toBe("600k Ft less than the 28 days before");
    expect(wonOf(won(1, 300_000), won(2, 300_000), 7).change).toBe("The same as the 7 days before");
    expect(wonOf(won(1, 300_000), won(0, 0), 7).change).toBe("Nothing in the 7 days before");
    expect(wonOf(won(0, 0), won(0, 0), 7).change).toBe("Nothing in the 7 days before either");
  });

  const at = (iso: string) => new Date(iso), now = at("2026-12-26T18:00:00Z");
  it("puts each win on its day in Budapest, the last seven and today", () => {
    const days = wonDays([at("2026-12-26T09:00:00Z"), at("2026-12-25T23:30:00Z"), at("2026-12-22T10:00:00Z")], 7, now);
    expect(days.map((d) => [d.label, d.count])).toEqual([["Sun 20", 0], ["Mon 21", 0], ["Tue 22", 1], ["Wed 23", 0], ["Thu 24", 0], ["Fri 25", 0], ["Today", 2]]);
  });
  it("shows the half day the period begins on only when something was won in it", () => {
    expect(wonDays([at("2026-12-19T19:00:00Z")], 7, now).map((d) => d.label)[0]).toBe("Sat 19");
  });
  it("28 days are four weeks, and every win is in one of them", () => {
    const days = wonDays([at("2026-11-28T18:00:00Z"), at("2026-12-12T17:00:00Z"), at("2026-12-26T17:59:00Z")], 28, now);
    expect(days.map((d) => [d.label, d.count])).toEqual([["to 5 Dec", 1], ["to 12 Dec", 1], ["to 19 Dec", 0], ["to today", 1]]);
  });
});
