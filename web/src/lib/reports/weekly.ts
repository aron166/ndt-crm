import { db } from "@/lib/db";
import { CALL_OUTCOMES } from "@/lib/leads/outcomes";
import { CALL_OUTCOMES as COMPANY_CALL_OUTCOMES } from "@/lib/outreach/queue";
import { revenueBreakdown, type Revenue, type RevenueRow } from "@/lib/campaigns/analytics";

/**
 * Weekly sales-engine report (growth playbook M7). Pure read, tenant-scoped,
 * ONE query per metric (7 per report). Shared by GET /api/reports/weekly, the
 * /reports/weekly page and the Monday cron email, so all three show the same
 * numbers. The pure helpers (window parsing, percentile, tier-A summary) carry
 * the logic and are unit-tested; the queries only fetch rows.
 *
 * Definitions (keep in sync with docs/api.md):
 * - window: [from, to) in UTC.
 * - call outcome: an interaction of type `call` whose outcome is in
 *   CALL_OUTCOME_KEYS below (so plain notes and `transcribed` queue rows never count). Superseded rows
 *   (a human correction of an auto-outcome) are skipped: the latest word counts.
 * - tier-A time to first contact: from the lead's INTAKE `call` task (the #118
 *   rule creates it at intake; a call task created more than 5 minutes after
 *   the lead is a callback and ignored) to the first logged call outcome on that
 *   lead. This is time to first CALL from the intake task, deliberately different from the board's 'Első kontakt' (lead creation to any first contact).
 * - demo scheduled: meeting tasks in the window that are not cancelled.
 * - demo held: a lead booking task (type meeting, starts_at set) starting in the
 *   window with status `done`.
 * - stage transition: a lead audit row whose before/after `status` differ.
 * - suppression hit: a suppression added in the window, or an email draft the
 *   suppression list cancelled (audit reason `suppressed`). Sends blocked inside
 *   sendEmail are not persisted anywhere, so they are not counted.
 * - revenue: converted = the yes that made a job (converted_at on an old lead) in the window; won = outcome won with closed_at in the window, with the
 *   deal's value, joined to channel, source, campaign (the lead tag, else the hub campaign of its
 *   member) and the member's segment. Pure grouping in campaigns/analytics revenueBreakdown.
 * - company touched: any non-superseded interaction linked to the company.
 */

export const MAX_WINDOW_DAYS = 92;
const DAY_MS = 86_400_000;
// The lead page's outcomes, the /calls ones and "Elértem" from Régi ügyfelek. A plain note is not an outcome.
const CALL_OUTCOME_KEYS: string[] = [...new Set([
  ...CALL_OUTCOMES.map((o) => o.key as string),
  ...COMPANY_CALL_OUTCOMES.map((o) => o.interactionOutcome).filter((o) => o !== "note"),
  "reached",
])];

export interface ReportWindow { from: Date; to: Date }

/** UTC instant of 00:00 Europe/Budapest on `now`'s Budapest calendar date (CET/CEST aware). */
export function budapestMidnight(now: Date): Date {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(now);
  const guess = new Date(`${date}T00:00:00Z`);
  // Offset of Budapest at that instant, read back from Intl (ponytail: one correction
  // pass is exact except when midnight itself sits in a DST gap, which Budapest never does).
  const at = (d: Date) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Budapest", hourCycle: "h23",
        year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
      }).formatToParts(d).map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - d.getTime();
  };
  return new Date(guess.getTime() - at(new Date(guess.getTime() - at(guess))));
}

/** The previous full Budapest week: [midnight 7 days ago, midnight today). */
export function previousBudapestWeek(now: Date): ReportWindow {
  const to = budapestMidnight(now);
  return { from: budapestMidnight(new Date(to.getTime() - 7 * DAY_MS + 12 * 3_600_000)), to };
}

/** Parse ?from=&to= (ISO date or datetime). Default: the 7 days ending now. */
export function parseWindow(
  fromRaw: string | null,
  toRaw: string | null,
  now: Date = new Date(),
): ReportWindow | { error: string } {
  const to = toRaw ? new Date(toRaw) : now;
  const from = fromRaw ? new Date(fromRaw) : new Date(to.getTime() - 7 * DAY_MS);
  if (Number.isNaN(to.getTime()) || Number.isNaN(from.getTime())) return { error: "Invalid date" };
  if (from.getTime() >= to.getTime()) return { error: "from must be before to" };
  if (to.getTime() - from.getTime() > MAX_WINDOW_DAYS * DAY_MS) {
    return { error: `Window longer than ${MAX_WINDOW_DAYS} days` };
  }
  return { from, to };
}

/** The `days` days ending at `now`. */
export function lastDays(days: number, now: Date = new Date()): ReportWindow {
  return { from: new Date(now.getTime() - days * DAY_MS), to: now };
}

/**
 * Percentile with linear interpolation between closest ranks (same as
 * Postgres percentile_cont). p in [0, 1]. Empty input -> null.
 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const rank = p * (s.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return s[lo] + (s[hi] - s[lo]) * (rank - lo);
}

export interface TierALeadRow {
  leadId: number;
  companyName: string | null;
  createdAt: Date;
  taskAt: Date | null;
  firstCallAt: Date | null;
}

export interface TierASummary {
  total: number;
  /** Tier A leads with no call task (tier set after intake, or the rule was off). */
  withoutTask: number;
  /** Have a task, no call outcome logged yet. */
  awaitingCall: number;
  contacted: number;
  medianMinutes: number | null;
  p90Minutes: number | null;
  leads: (TierALeadRow & { minutesToContact: number | null })[];
}

export function summarizeTierA(rows: TierALeadRow[]): TierASummary {
  const leads = rows.map((r) => ({
    ...r,
    // A call logged before the task existed is "instant", never negative.
    minutesToContact: r.taskAt && r.firstCallAt
      ? Math.max(0, (r.firstCallAt.getTime() - r.taskAt.getTime()) / 60_000)
      : null,
  }));
  const minutes = leads.flatMap((l) => (l.minutesToContact === null ? [] : [l.minutesToContact]));
  const round = (n: number | null) => (n === null ? null : Math.round(n));
  return {
    total: rows.length,
    withoutTask: rows.filter((r) => !r.taskAt).length,
    awaitingCall: rows.filter((r) => r.taskAt && !r.firstCallAt).length,
    contacted: minutes.length,
    medianMinutes: round(percentile(minutes, 0.5)),
    p90Minutes: round(percentile(minutes, 0.9)),
    leads,
  };
}

export interface WeeklyReport {
  from: Date;
  to: Date;
  leadsBySourceTier: { source: string | null; tier: string | null; count: number }[];
  leadsTotal: number;
  tierA: TierASummary;
  callOutcomes: { outcome: string; count: number }[];
  callsTotal: number;
  demos: { booked: number; scheduled: number; held: number };
  stageTransitions: { from: string | null; to: string; count: number }[];
  suppression: { added: number; draftsCancelled: number };
  topCompanies: { companyId: number; name: string; touches: number; lastTouchAt: Date }[];
  revenue: Revenue;
  /** When each win of the window was won. */
  wonAt: Date[];
}

const sum = (rows: { count: number }[]) => rows.reduce((a, r) => a + r.count, 0);

export interface RawRevenue extends Omit<RevenueRow, "converted" | "won"> { outcome: string; convertedAt: Date | null; closedAt: Date | null }

const inside = (d: Date | null, from: Date, to: Date) => d != null && d.getTime() >= from.getTime() && d.getTime() < to.getTime();

/**
 * Flags scoped to [from, to): converted = converted_at inside, won = outcome won AND closed_at inside.
 * A lead converted last week and won this week is "won" now, not "converted" now, so a week's figures
 * do not change when the report is re-run later. Rows that are neither are dropped.
 */
export function windowRevenueRows(raw: readonly RawRevenue[], { from, to }: ReportWindow): RevenueRow[] {
  return raw.flatMap(({ outcome, convertedAt, closedAt, ...r }) => {
    const converted = inside(convertedAt, from, to), won = outcome === "won" && inside(closedAt, from, to);
    return converted || won ? [{ ...r, converted, won }] : [];
  });
}

export async function getWeeklyReport(tenantId: number, { from, to }: ReportWindow): Promise<WeeklyReport> {
  const [bySource, tierARows, outcomes, demoRows, transitions, suppressionRows, companies, revenueRows] = await Promise.all([
    db.$queryRaw<{ source: string | null; tier: string | null; count: number }[]>`
      SELECT COALESCE(l."channel", l."source") AS "source", l."tier", COUNT(*)::int AS "count"
        FROM "leads" l
       WHERE l."tenant_id" = ${tenantId} AND l."created_at" >= ${from} AND l."created_at" < ${to}
       GROUP BY 1, 2
       ORDER BY 3 DESC`,

    db.$queryRaw<TierALeadRow[]>`
      SELECT l."id" AS "leadId", c."name" AS "companyName", l."created_at" AS "createdAt",
             t."taskAt", i."firstCallAt"
        FROM "leads" l
        LEFT JOIN "companies" c ON c."id" = l."company_id" AND c."tenant_id" = l."tenant_id" AND c."deleted_at" IS NULL
        LEFT JOIN LATERAL (
          SELECT MIN(tk."created_at") AS "taskAt" FROM "tasks" tk
           WHERE tk."tenant_id" = l."tenant_id" AND tk."lead_id" = l."id" AND tk."type" = 'call'
             -- Only the INTAKE call task counts: a later callback task (type call, created by
             -- logging callback_requested) must not become the start, otherwise a lead with no
             -- intake task reads as contacted in 0 minutes.
             AND tk."created_at" <= l."created_at" + interval '5 minutes'
        ) t ON true
        LEFT JOIN LATERAL (
          SELECT MIN(it."occurred_at") AS "firstCallAt" FROM "interactions" it
           WHERE it."tenant_id" = l."tenant_id" AND it."lead_id" = l."id" AND it."type" = 'call'
             AND it."outcome" = ANY(${CALL_OUTCOME_KEYS})
        ) i ON true
       WHERE l."tenant_id" = ${tenantId} AND l."tier" = 'A'
         AND l."created_at" >= ${from} AND l."created_at" < ${to}
       ORDER BY l."created_at"`,

    db.$queryRaw<{ outcome: string; count: number }[]>`
      SELECT i."outcome", COUNT(*)::int AS "count"
        FROM "interactions" i
       WHERE i."tenant_id" = ${tenantId} AND i."type" = 'call'
         AND i."outcome" = ANY(${CALL_OUTCOME_KEYS})
         AND i."occurred_at" >= ${from} AND i."occurred_at" < ${to}
         AND NOT EXISTS (SELECT 1 FROM "interactions" s WHERE s."supersedes_interaction_id" = i."id" AND s."tenant_id" = i."tenant_id")
       GROUP BY 1
       ORDER BY 2 DESC`,

    db.$queryRaw<{ booked: number; scheduled: number; held: number }[]>`
      SELECT
        (SELECT COUNT(*)::int FROM "interactions" i
          WHERE i."tenant_id" = ${tenantId} AND i."type" = 'call' AND i."outcome" = 'meeting_booked'
            AND i."occurred_at" >= ${from} AND i."occurred_at" < ${to}
            AND NOT EXISTS (SELECT 1 FROM "interactions" s WHERE s."supersedes_interaction_id" = i."id" AND s."tenant_id" = i."tenant_id")
        ) AS "booked",
        (COUNT(*) FILTER (WHERE t."status" <> 'cancelled'))::int AS "scheduled",
        (COUNT(*) FILTER (WHERE t."status" = 'done'))::int AS "held"
        FROM "tasks" t
       WHERE t."tenant_id" = ${tenantId} AND t."lead_id" IS NOT NULL AND t."type" = 'meeting'
         AND t."starts_at" >= ${from} AND t."starts_at" < ${to}`,

    db.$queryRaw<{ from: string | null; to: string; count: number }[]>`
      SELECT a."changes"->'before'->>'status' AS "from", a."changes"->'after'->>'status' AS "to",
             COUNT(*)::int AS "count"
        FROM "audit_log" a
       WHERE a."tenant_id" = ${tenantId} AND a."entity_type" = 'lead' AND a."action" = 'update'
         AND a."occurred_at" >= ${from} AND a."occurred_at" < ${to}
         AND a."changes"->'after'->>'status' IS NOT NULL
         AND (a."changes"->'before'->>'status') IS DISTINCT FROM (a."changes"->'after'->>'status')
       GROUP BY 1, 2
       ORDER BY 3 DESC`,

    db.$queryRaw<{ added: number; draftsCancelled: number }[]>`
      SELECT
        (SELECT COUNT(*)::int FROM "suppressions" s
          WHERE s."tenant_id" = ${tenantId} AND s."created_at" >= ${from} AND s."created_at" < ${to}) AS "added",
        (SELECT COUNT(*)::int FROM "audit_log" a
          WHERE a."tenant_id" = ${tenantId} AND a."entity_type" = 'email_draft'
            AND a."occurred_at" >= ${from} AND a."occurred_at" < ${to}
            AND a."changes"->'after'->>'reason' = 'suppressed') AS "draftsCancelled"`,

    db.$queryRaw<{ companyId: number; name: string; touches: number; lastTouchAt: Date }[]>`
      SELECT c."id" AS "companyId", c."name", COUNT(*)::int AS "touches", MAX(i."occurred_at") AS "lastTouchAt"
        FROM "interactions" i
        JOIN "companies" c ON c."id" = i."company_id" AND c."tenant_id" = i."tenant_id" AND c."deleted_at" IS NULL
       WHERE i."tenant_id" = ${tenantId} AND i."occurred_at" >= ${from} AND i."occurred_at" < ${to}
         AND NOT EXISTS (SELECT 1 FROM "interactions" s WHERE s."supersedes_interaction_id" = i."id" AND s."tenant_id" = i."tenant_id")
       GROUP BY c."id", c."name"
       ORDER BY 3 DESC, 4 DESC
       LIMIT 10`,

    db.$queryRaw<RawRevenue[]>`
      SELECT l."outcome", COALESCE(l."converted_at", w."yes_at") AS "convertedAt", l."closed_at" AS "closedAt",
             (CASE WHEN d."id" IS NULL THEN w."net" ELSE d."value" END)::float AS "value",
             (CASE WHEN d."id" IS NULL AND w."net" IS NOT NULL THEN 'HUF' ELSE d."currency" END) AS "currency", l."channel", l."source",
             COALESCE(l."campaign", m."slug") AS "campaign", m."segment"
        FROM "leads" l
        LEFT JOIN "deals" d ON d."id" = l."converted_deal_id" AND d."tenant_id" = l."tenant_id"
        -- What they said yes to; an old lead has its price on the deal.
        LEFT JOIN LATERAL (
          SELECT SUM(wk."net_amount") AS "net", MIN(wk."accepted_at") FILTER (WHERE wk."kind" <> 'demo') AS "yes_at" FROM "works" wk WHERE wk."lead_id" = l."id" AND wk."tenant_id" = l."tenant_id" AND wk."cancelled_at" IS NULL
        ) w ON true
        LEFT JOIN LATERAL (
          SELECT cm."segment", c."slug" FROM "campaign_members" cm JOIN "campaigns" c ON c."id" = cm."campaign_id"
           WHERE cm."lead_id" = l."id" AND cm."tenant_id" = l."tenant_id" ORDER BY cm."id" LIMIT 1
        ) m ON true
       WHERE l."tenant_id" = ${tenantId}
         AND ((COALESCE(l."converted_at", w."yes_at") >= ${from} AND COALESCE(l."converted_at", w."yes_at") < ${to})
           OR (l."outcome" = 'won' AND l."closed_at" >= ${from} AND l."closed_at" < ${to}))`,
  ]);

  return {
    from,
    to,
    leadsBySourceTier: bySource,
    leadsTotal: sum(bySource),
    tierA: summarizeTierA(tierARows),
    callOutcomes: outcomes,
    callsTotal: sum(outcomes),
    demos: demoRows[0] ?? { booked: 0, scheduled: 0, held: 0 },
    stageTransitions: transitions,
    suppression: suppressionRows[0] ?? { added: 0, draftsCancelled: 0 },
    topCompanies: companies,
    revenue: revenueBreakdown(windowRevenueRows(revenueRows, { from, to })),
    wonAt: revenueRows.flatMap((r) => (r.outcome === "won" && inside(r.closedAt, from, to) ? [r.closedAt!] : [])),
  };
}
