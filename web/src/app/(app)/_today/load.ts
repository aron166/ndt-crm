import { db } from "@/lib/db";
import { comingDays, type ComingDay } from "@/lib/dashboard/coming";
import { moneyOf, type Money } from "@/lib/dashboard/money";
import { dashboardJobs, offersOut } from "@/lib/dashboard/queries";
import { budapestDay } from "@/lib/day";
import type { WaitingOffer } from "@/lib/quotes/waiting";
import { jobItem, leadItem, taskItem } from "./coming-items";
import { LATELY, latelyOf, WITHIN, type LatelyEvent } from "./lately-events";
import { needsOf, type Needs } from "./needs";
import { pipelineOf, readLeads, type Pipeline } from "./open-leads";
import { getToday, type ReplyCheck, type Who } from "./queries";

export interface DashboardData {
  now: Date;
  /** Whose day it is. The money, the pipeline and the offers are always the business's. */
  who: Who;
  needs: Needs;
  checks: ReplyCheck[]; checkTotal: number; moreChecks: number;
  /** Everything due, also what is behind a link; `late` of these. */
  total: number; late: number;
  /** Past the limits of the queries: behind a link, all of them late. */
  cut: { leads: number; calls: number; tasks: number };
  undated: number; undatedParked: number;
  money: Money; pipeline: Pipeline;
  coming: ComingDay[]; waiting: WaitingOffer[]; lately: LatelyEvent[];
  /** Nothing in the business yet. */
  fresh: boolean;
}

export async function loadDashboard(tenantId: number, userId: number | null, now: Date, allChecks: boolean, who?: Who): Promise<DashboardData> {
  const [today, { open, lately }, jobs, waiting] = await Promise.all([
    getToday(userId, now, allChecks, who), readLeads(tenantId, new Date(now.getTime() - (WITHIN + 1) * 86_400_000), LATELY), dashboardJobs(tenantId, now), offersOut(tenantId, now),
  ]);
  const theirs = <T extends { ownerId: number | null }>(rows: T[]) => (today.everyone ? rows : rows.filter((r) => r.ownerId == null || r.ownerId === userId));
  const myJobs = theirs(jobs);
  const needs = needsOf({ ...today, jobs: myJobs.filter((w) => w.due && budapestDay(w.due) <= budapestDay(now)) }, new Map(open.map((r) => [r.id, r.value])), now);
  const all = [...(needs.next ? [needs.next] : []), ...needs.calls, ...needs.old, ...needs.booked, ...needs.also];
  const cut = { leads: today.moreLeads, calls: today.moreCalls, tasks: today.moreTasks }, cutAll = cut.leads + cut.calls + cut.tasks;
  const nothing = open.length === 0 && lately.length === 0 && jobs.length === 0 && waiting.length === 0 && all.length === 0 && today.checkTotal === 0;
  return {
    now, who: today.everyone ? "all" : "mine", needs, checks: today.checks, checkTotal: today.checkTotal, moreChecks: today.moreChecks, cut,
    total: all.length + today.checkTotal + cutAll, late: all.filter((r) => r.late).length + cutAll,
    undated: today.undated, undatedParked: today.undatedParked,
    money: moneyOf(jobs, now), pipeline: pipelineOf(open),
    coming: comingDays([...theirs(open).flatMap(leadItem), ...myJobs.flatMap(jobItem), ...today.ahead.map(taskItem)], now),
    waiting, lately: latelyOf(lately, jobs, waiting, now),
    fresh: nothing && (await db.lead.findFirst({ where: { tenantId }, select: { id: true } })) == null,
  };
}
