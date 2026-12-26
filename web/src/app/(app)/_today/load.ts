import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { comingDays, DAYS_AHEAD, type ComingDay, type ComingItem } from "@/lib/dashboard/coming";
import type { Money } from "@/lib/dashboard/money";
import { loadMoney, waitingOffers, type WaitingOffer } from "@/lib/dashboard/queries";
import { budapestDay, isDayOnly } from "@/lib/day";
import { en } from "@/lib/en";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { fullName } from "@/lib/utils";
import { works, type WorkRow } from "@/lib/work/read";
import { whatIs } from "@/lib/work/work";
import { loadLeadRows } from "../leads/table/load";
import { inScope, parseQuery, perKind, type LeadRow } from "../leads/table/rows";
import { toQueueRow, QUEUE_SELECT } from "../leads/queue/queue-data";
import { latelyOf, type LatelyEvent } from "./lately-events";
import { needsOf, stepType, withoutName, type Needs } from "./needs";
import { getToday, type ReplyCheck } from "./queries";

export interface DashboardData {
  now: Date;
  needs: Needs;
  checks: ReplyCheck[]; checkTotal: number; moreChecks: number;
  /** Everything due, also what is behind a link; `late` of these. */
  total: number; late: number;
  /** Past the limits of the queries: behind a link, all of them late. */
  cut: { leads: number; calls: number; tasks: number };
  undated: number; undatedParked: number;
  /** The person owns no open opportunity, so everyone's calls are shown. */
  everyone: boolean;
  /** What everyone together has to call, when a colleague has something due. */
  everyoneDue: number | null;
  money: Money;
  pipeline: { kinds: ReturnType<typeof perKind>; count: number; priced: number };
  coming: ComingDay[]; waiting: WaitingOffer[]; lately: LatelyEvent[];
  /** Nothing in the business yet. */
  fresh: boolean;
}

export async function loadDashboard(tenantId: number, userId: number | null, now: Date, allChecks: boolean): Promise<DashboardData> {
  const [today, { rows }, jobs, money, waiting] = await Promise.all([
    getToday(userId, now, allChecks), loadLeadRows(tenantId), works(tenantId, {}, now), loadMoney(tenantId, now), waitingOffers(tenantId, now),
  ]);
  const needs = needsOf(today, new Map(rows.map((r) => [r.id, r.value])), now);
  const open = inScope(rows, parseQuery({}), now), due = inScope(rows, parseQuery({ show: "today" }), now);
  const mine = (ownerId: number | null) => ownerId == null || ownerId === userId;
  const coming = comingDays([
    ...open.filter((r) => today.everyone || mine(r.ownerId)).flatMap(leadItem),
    ...jobs.filter((w) => !w.finished && mine(w.ownerId)).flatMap(jobItem),
    ...await taskItems(tenantId, userId, now),
  ], now);
  const all = [...(needs.next ? [needs.next] : []), ...needs.calls, ...needs.booked, ...needs.also];
  const cut = { leads: today.moreLeads, calls: today.moreCalls, tasks: today.moreTasks }, cutAll = cut.leads + cut.calls + cut.tasks;
  return {
    now, needs, checks: today.checks, checkTotal: today.checkTotal, moreChecks: today.moreChecks, cut,
    total: all.length + today.checkTotal + cutAll, late: all.filter((r) => r.late).length + cutAll,
    undated: today.undated, undatedParked: today.undatedParked, everyone: today.everyone,
    everyoneDue: !today.everyone && due.some((r) => !mine(r.ownerId)) ? due.length : null,
    money, pipeline: { kinds: perKind(open), count: open.length, priced: open.filter((r) => r.value != null).length },
    coming, waiting, lately: latelyOf(rows, jobs, waiting, now),
    fresh: rows.length === 0 && jobs.length === 0 && waiting.length === 0 && all.length === 0 && today.checkTotal === 0,
  };
}

function leadItem(r: LeadRow): ComingItem[] {
  const at = r.pausedUntil ?? r.nextDue;
  if (!at) return [];
  const type = stepType(r.nextAction);
  return [{ key: `l${r.id}`, leadId: r.id, at, booked: type === "visit" && !isDayOnly(at), type, name: en(r.name), what: r.nextAction && en(r.nextAction), href: `/leads/${r.id}?from=ma`, amount: r.value }];
}

function jobItem(w: WorkRow): ComingItem[] {
  if (!w.due) return [];
  const booked = !isDayOnly(w.due);
  return [{ key: `w${w.id}`, leadId: w.leadId, at: w.due, booked, type: booked ? "visit" : w.step === "Check the payment" ? "payment" : "job", name: w.customer, what: booked ? w.step : [w.step, whatIs(w.title, w.kind)].join(", "), href: `/work/${w.id}`, amount: w.net || null }];
}

/** The tasks of the next days, mine and nobody's: the same ones getToday shows on their day. */
async function taskItems(tenantId: number, userId: number | null, now: Date): Promise<ComingItem[]> {
  const day = budapestDay(now) * 86_400_000;
  const where: Prisma.TaskWhereInput = {
    tenantId, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null, workId: null,
    dueDate: { gte: new Date(day), lt: new Date(day + (DAYS_AHEAD + 1) * 86_400_000) }, // comingDays keeps the exact days
    AND: [{ OR: [...(userId != null ? [{ assignedToId: userId }] : []), { assignedToId: null }] }, notHeldContact(await doNotCallIds(tenantId))],
  };
  const rows = await db.task.findMany({
    where, orderBy: { dueDate: "asc" }, take: 200,
    select: { id: true, title: true, type: true, dueDate: true, startsAt: true, leadId: true, setMembership: true, company: { select: { name: true } }, person: { select: { firstName: true, lastName: true } }, lead: { select: QUEUE_SELECT } },
  });
  return rows.map((t): ComingItem => {
    const meeting = t.type === "meeting", at = (meeting && t.startsAt) || t.dueDate!;
    const name = t.company?.name ?? (t.lead ? toQueueRow(t.lead).name : t.person ? fullName(t.person.firstName, t.person.lastName) : null);
    return {
      key: `t${t.id}`, leadId: t.leadId, at, booked: !isDayOnly(at) && (meeting ? t.startsAt != null : (t.setMembership?.includes(CALLBACK_TAG) ?? false)), type: meeting ? "visit" : t.type === "call" ? "call" : "task",
      name: name ? en(name) : en(t.title), what: name && en(withoutName(t.title, name)), href: t.leadId != null ? `/leads/${t.leadId}?from=ma` : `/tasks/${t.id}`, amount: null,
    };
  });
}
