import { describe, expect, it } from "vitest";
import { emptyRevenue } from "@/lib/campaigns/analytics";
import { change, compareReports, moneyBy, windowBefore } from "./compare";
import { summarizeTierA, type WeeklyReport } from "./weekly";

const names = { source: (k: string | null) => ({ web: "Website", web_form: "Website", telefon: "Phone" })[k ?? ""] ?? "Unknown", outcome: (k: string) => `call ${k}`, stage: (k: string) => k.toUpperCase() };
const report = (over: Partial<WeeklyReport> = {}): WeeklyReport => ({
  from: new Date(0), to: new Date(1), leadsBySourceTier: [], leadsTotal: 0, tierA: summarizeTierA([]), callOutcomes: [], callsTotal: 0,
  demos: { booked: 0, scheduled: 0, held: 0 }, stageTransitions: [], suppression: { added: 0, draftsCancelled: 0 }, topCompanies: [], revenue: emptyRevenue(), ...over,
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
  it("keeps money and activity at zero, and leaves out what had nothing in both periods", () => {
    expect(compareReports(report(), report(), names).map((g) => g.key)).toEqual(["money", "work"]);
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
  const cell = { leads: 1, converted: 1, convertedValue: 500, won: 0, wonValue: 0, otherCurrency: 0 };
  const seg = { source: names.source, segment: (k: string) => `Segment ${k}` };
  it("lists a cut that knows a name and drops one that only says unknown", () => {
    const r = { ...emptyRevenue(), total: cell, byChannel: [{ key: "web", ...cell }, { key: null, ...cell }], byCampaign: [{ key: null, ...cell }], bySegment: [{ key: "A", ...cell }] };
    expect(moneyBy(r, seg).map((l) => [l.by, l.label, l.jobs, l.jobsValue])).toEqual([["channel", "Website", 1, 500], ["channel", "Unknown", 1, 500], ["segment", "Segment A", 1, 500]]);
  });
  it("is empty when nothing was won", () => expect(moneyBy(emptyRevenue(), seg)).toEqual([]));
});
