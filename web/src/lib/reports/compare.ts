import type { Revenue, RevenueKeyed } from "@/lib/campaigns/analytics";
import type { DotDay } from "@/components/frame/DotDays";
import { budapestDay } from "@/lib/day";
import { moneyShort } from "@/lib/money";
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

/** Every number of the report once, in groups. A row with nothing in either period is left out, and so is a group without rows. */
export function compareReports(a: WeeklyReport, b: WeeklyReport, names: CompareNames): CompareGroup[] {
  const row = (key: string, label: string, now: number | null, before: number | null, unit: Unit = "count", about?: string): CompareRow => ({ key, label, about, unit, now, before });
  const of = (r: WeeklyReport) => ({
    sources: r.leadsBySourceTier.map((x): [string, number, string?] => [names.source(x.source), x.count, x.tier ? `tier ${x.tier}` : undefined]),
    calls: r.callOutcomes.map((x): [string, number] => [names.outcome(x.outcome), x.count]),
    stages: r.stageTransitions.map((x): [string, number] => [`${x.from ? names.stage(x.from) : "New"} to ${names.stage(x.to)}`, x.count]),
  });
  const x = of(a), y = of(b), t = a.tierA, u = b.tierA, v = a.revenue.total, w = b.revenue.total;
  const groups: CompareGroup[] = [
    { key: "money", label: "Money, net", rows: [
      row("won", "Opportunities won", v.won, w.won), row("won-value", "Value won", v.wonValue, w.wonValue, "money"),
    ] },
    { key: "work", label: "Activity", rows: [
      row("leads", "New opportunities", a.leadsTotal, b.leadsTotal), row("calls", "Calls", a.callsTotal, b.callsTotal), row("booked", "Demos booked", a.demos.booked, b.demos.booked),
      row("scheduled", "Demos in the calendar", a.demos.scheduled, b.demos.scheduled), row("held", "Demos held", a.demos.held, b.demos.held),
    ] },
    { key: "tier-a", label: "Tier A, until the first call", rows: [
      row("a-total", "Tier A opportunities", t.total, u.total), row("a-called", "Called", t.contacted, u.contacted), row("a-waiting", "Waiting for a call", t.awaitingCall, u.awaitingCall),
      row("a-no-task", "No call task", t.withoutTask, u.withoutTask), row("a-median", "Median wait", t.medianMinutes, u.medianMinutes, "minutes"),
      row("a-p90", "Nine of ten within", t.p90Minutes, u.p90Minutes, "minutes"),
    ] },
    { key: "sources", label: "New opportunities by source", rows: merge("source", x.sources, y.sources) },
    { key: "outcomes", label: "Calls by result", rows: merge("outcome", x.calls, y.calls) },
    { key: "stages", label: "Moves between stages", rows: merge("stage", x.stages, y.stages) },
    { key: "suppression", label: "Do not contact", rows: [
      row("s-added", "New addresses", a.suppression.added, b.suppression.added), row("s-drafts", "Drafts cancelled", a.suppression.draftsCancelled, b.suppression.draftsCancelled),
    ] },
  ];
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.now || r.before) })).filter((g) => g.rows.length > 0);
}

/** This period minus the one before. Null where one side has no number (no call in tier A). */
export const change = (r: Pick<CompareRow, "now" | "before">): number | null => (r.now == null || r.before == null ? null : r.now - r.before);

export interface MoneyLine { key: string; label: string; by: string; won: number; wonValue: number }

/** Where the money came from: each source, campaign and segment with a win, two keys of one name as one line. A cut that knows nothing but "unknown" says nothing. */
export function moneyBy(r: Revenue, names: Pick<CompareNames, "source"> & { segment: (key: string) => string }): MoneyLine[] {
  const cut = (by: string, rows: RevenueKeyed[], label: (key: string) => string, none = "Unknown") => {
    const won = rows.filter((x) => x.won > 0);
    if (!won.some((x) => x.key)) return [];
    const lines = new Map<string, MoneyLine>();
    for (const x of won) {
      const name = x.key ? label(x.key) : none;
      const line = lines.get(name) ?? { key: `${by}:${name}`, by, label: name, won: 0, wonValue: 0 };
      lines.set(name, { ...line, won: line.won + x.won, wonValue: line.wonValue + x.wonValue });
    }
    return [...lines.values()].sort((a, b) => b.wonValue - a.wonValue);
  };
  return [...cut("source", r.byOrigin, names.source), ...cut("campaign", r.byCampaign, (k) => k, "No campaign"), ...cut("segment", r.bySegment, names.segment)];
}

/** What was won in the period, and the change against the one before it, in words. */
export function wonOf(a: WeeklyReport, b: WeeklyReport, days: number): { value: number; count: number; change: string } {
  const now = a.revenue.total, before = b.revenue.total, diff = now.wonValue - before.wonValue, then = `the ${days} days before`;
  return {
    value: now.wonValue, count: now.won,
    change: before.won === 0 ? `Nothing in ${then}${now.won === 0 ? " either" : ""}` : diff === 0 ? `The same as ${then}` : `${moneyShort(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${then}`,
  };
}

const DAY = 86_400_000;
const dayName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

/** When the wins of the period fell: its days, or its weeks when there are more than fit beside each other. A period begins in the middle of a day: that half day shows only with a win in it. */
export function wonDays(wonAt: Date[], days: number, now: Date): DotDay[] {
  const today = budapestDay(now);
  if (days > 7) {
    const ago = wonAt.map((d) => Math.min(days / 7 - 1, Math.floor((now.getTime() - d.getTime()) / (7 * DAY))));
    return Array.from({ length: days / 7 }, (_, i) => days / 7 - 1 - i)
      .map((n) => ({ key: String(n), label: `to ${n === 0 ? "today" : dayMonth.format((today - n * 7) * DAY)}`, count: ago.filter((x) => x === n).length }));
  }
  const at = wonAt.map(budapestDay);
  return Array.from({ length: days + 1 }, (_, i) => today - days + i)
    .map((d) => ({ key: String(d), label: d === today ? "Today" : dayName.format(d * DAY).replace(",", ""), count: at.filter((x) => x === d).length }))
    .filter((d, i) => i > 0 || d.count > 0);
}
