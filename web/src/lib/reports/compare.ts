import type { Revenue, RevenueKeyed } from "@/lib/campaigns/analytics";
import type { ReportWindow, WeeklyReport } from "./weekly";

// The report on screen: one table of this period, the one before it, and the difference. Pure.

export type Unit = "count" | "money" | "minutes";
export interface CompareRow { key: string; label: string; about?: string; unit: Unit; now: number | null; before: number | null }
export interface CompareGroup { key: string; label: string; rows: CompareRow[] }
export interface CompareNames { source: (key: string | null) => string; outcome: (key: string) => string; stage: (key: string) => string }

/** The equally long period that ended where this one begins. */
export function windowBefore({ from, to }: ReportWindow): ReportWindow {
  return { from: new Date(from.getTime() - (to.getTime() - from.getTime())), to: from };
}

/** Rows of both periods under one name, the largest first. Two keys with the same name are one row. */
function merge(prefix: string, now: [string, number, string?][], before: [string, number, string?][]): CompareRow[] {
  const rows = new Map<string, CompareRow>();
  const add = (list: [string, number, string?][], side: "now" | "before") => {
    for (const [label, n, about] of list) {
      const id = `${label}|${about ?? ""}`;
      const row = rows.get(id) ?? { key: `${prefix}:${id}`, label, about, unit: "count" as const, now: 0, before: 0 };
      row[side] = (row[side] ?? 0) + n;
      rows.set(id, row);
    }
  };
  add(now, "now");
  add(before, "before");
  return [...rows.values()].sort((a, b) => b.now! - a.now! || b.before! - a.before!);
}

/** Every number of the report once, in groups. A group with nothing in either period is left out, except the first two, and so is a row without a number. */
export function compareReports(a: WeeklyReport, b: WeeklyReport, names: CompareNames): CompareGroup[] {
  const row = (key: string, label: string, now: number | null, before: number | null, unit: Unit = "count", about?: string): CompareRow => ({ key, label, about, unit, now, before });
  const of = (r: WeeklyReport) => ({
    sources: r.leadsBySourceTier.map((x): [string, number, string?] => [names.source(x.source), x.count, x.tier ? `tier ${x.tier}` : undefined]),
    calls: r.callOutcomes.map((x): [string, number] => [names.outcome(x.outcome), x.count]),
    stages: r.stageTransitions.map((x): [string, number] => [`${x.from ? names.stage(x.from) : "New"} to ${names.stage(x.to)}`, x.count]),
  });
  const x = of(a), y = of(b), t = a.tierA, u = b.tierA, v = a.revenue.total, w = b.revenue.total;
  const groups: CompareGroup[] = [
    { key: "money", label: "Money", rows: [
      row("jobs", "Became a job", v.converted, w.converted), row("jobs-value", "Value of those jobs", v.convertedValue, w.convertedValue, "money"),
      row("won", "Won", v.won, w.won), row("won-value", "Value won", v.wonValue, w.wonValue, "money"),
    ] },
    { key: "work", label: "Activity", rows: [
      row("leads", "New sales", a.leadsTotal, b.leadsTotal), row("calls", "Calls", a.callsTotal, b.callsTotal), row("booked", "Demos booked", a.demos.booked, b.demos.booked),
      row("scheduled", "Demos in the calendar", a.demos.scheduled, b.demos.scheduled), row("held", "Demos held", a.demos.held, b.demos.held),
    ] },
    { key: "tier-a", label: "Tier A, until the first call", rows: t.total + u.total === 0 ? [] : [
      row("a-total", "Tier A sales", t.total, u.total), row("a-called", "Called", t.contacted, u.contacted), row("a-waiting", "Waiting for a call", t.awaitingCall, u.awaitingCall),
      row("a-no-task", "No call task", t.withoutTask, u.withoutTask), row("a-median", "Median wait", t.medianMinutes, u.medianMinutes, "minutes"),
      row("a-p90", "Nine of ten within", t.p90Minutes, u.p90Minutes, "minutes"),
    ] },
    { key: "sources", label: "New sales by source", rows: merge("source", x.sources, y.sources) },
    { key: "outcomes", label: "Calls by result", rows: merge("outcome", x.calls, y.calls) },
    { key: "stages", label: "Moves between stages", rows: merge("stage", x.stages, y.stages) },
    { key: "suppression", label: "Do not contact", rows: a.suppression.added + a.suppression.draftsCancelled + b.suppression.added + b.suppression.draftsCancelled === 0 ? [] : [
      row("s-added", "New addresses", a.suppression.added, b.suppression.added), row("s-drafts", "Drafts cancelled", a.suppression.draftsCancelled, b.suppression.draftsCancelled),
    ] },
  ];
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.now != null || r.before != null) })).filter((g) => g.rows.length > 0);
}

/** This period minus the one before. Null where one side has no number (no call in tier A). */
export const change = (r: Pick<CompareRow, "now" | "before">): number | null => (r.now == null || r.before == null ? null : r.now - r.before);

export interface MoneyLine { key: string; label: string; by: string; won: number; wonValue: number; jobs: number; jobsValue: number }

/** Where the money came from: each channel, source, campaign and segment with a job or a win. A cut that knows nothing but "unknown" says nothing. */
export function moneyBy(r: Revenue, names: Pick<CompareNames, "source"> & { segment: (key: string) => string }): MoneyLine[] {
  const cut = (by: string, rows: RevenueKeyed[], label: (key: string) => string, none = "Unknown") => {
    const with_ = rows.filter((x) => x.won > 0 || x.converted > 0);
    if (!with_.some((x) => x.key)) return [];
    return with_.map((x) => ({ key: `${by}:${x.key ?? ""}`, by, label: x.key ? label(x.key) : none, won: x.won, wonValue: x.wonValue, jobs: x.converted, jobsValue: x.convertedValue }));
  };
  return [...cut("channel", r.byChannel, names.source), ...cut("source", r.bySource, names.source), ...cut("campaign", r.byCampaign, (k) => k, "No campaign"), ...cut("segment", r.bySegment, names.segment)];
}
