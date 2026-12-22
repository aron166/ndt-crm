import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { firstPhone } from "@/lib/phone";
import { budapestMidnight } from "@/lib/reports/weekly";
import { fullName } from "@/lib/utils";
import { getQueueTotal, queueWhere, toQueueRow, QUEUE_SELECT } from "../leads/queue/queue-data";
import { askedText, buildToday, type TodayLead } from "./today";

const TENANT_ID = 1;
/** Per list, for what is already late. What is due today is never cut for a late one. */
const LATE_LIMIT = 50;
const TODAY_LIMIT = 200;
const LEAD_SELECT = { ...QUEUE_SELECT, message: true } as const;
const PERSON = { select: { firstName: true, lastName: true, phone: true } } as const;
const CALL_SELECT = {
  id: true, title: true, dueDate: true, leadId: true, setMembership: true,
  lead: { select: LEAD_SELECT }, person: PERSON,
  company: {
    select: {
      name: true, city: true,
      contacts: { where: { tenantId: TENANT_ID, endedAt: null, person: { deletedAt: null } }, orderBy: [{ isPrimary: "desc" }, { id: "asc" }], select: { phone: true, person: PERSON } },
    },
  },
} satisfies Prisma.TaskSelect;
type CallTask = Prisma.TaskGetPayload<{ select: typeof CALL_SELECT }>;

/** Everything the Ma page shows for one user. Read only. */
export async function getToday(userId: number | null, now: Date) {
  const midnight = budapestMidnight(now);
  // 36 hours past midnight is always tomorrow, also on the 23 and 25 hour days.
  const tomorrow = budapestMidnight(new Date(midnight.getTime() + 36 * 3_600_000));
  const late = { lt: midnight };
  const today = { gte: midnight, lt: tomorrow };
  // Nobody's work is everybody's: an unassigned lead or task must not vanish.
  const mine = { OR: [...(userId != null ? [{ assignedToId: userId }] : []), { assignedToId: null }] };
  // Someone who owns no open lead sees everyone's leads (same rule as the lead list). Tasks stay their own.
  const everyone = userId == null || (await getQueueTotal(userId)) === 0;
  // A parked (recall) lead whose day has come is due like any other.
  const dueWhere: Prisma.LeadWhereInput = {
    AND: [{ tenantId: TENANT_ID, outcome: "open", convertedDealId: null }, ...(everyone ? [] : [mine])],
  };
  const leadWhere: Prisma.LeadWhereInput = { AND: [queueWhere(null, TENANT_ID), ...(everyone ? [] : [mine])] };
  const taskWhere: Prisma.TaskWhereInput = {
    tenantId: TENANT_ID, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null, ...mine,
  };
  const callWhere = { ...taskWhere, type: "call" };
  // NOT (type = 'call') would drop rows with no type at all.
  const otherWhere: Prisma.TaskWhereInput = { AND: [taskWhere, { OR: [{ type: null }, { type: { not: "call" } }] }] };

  const leadsDue = (nextDue: { lt: Date }, take: number) =>
    db.lead.findMany({ where: { ...dueWhere, nextDue }, select: LEAD_SELECT, orderBy: [{ nextDue: "asc" }, { createdAt: "asc" }], take });
  const callsDue = (dueDate: { lt: Date }, take: number) =>
    db.task.findMany({ where: { ...callWhere, dueDate }, select: CALL_SELECT, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take });

  const [lateLeads, todayLeads, leadTotal, undated, lateCalls, todayCalls, callTotal, tasks, taskTotal] = await Promise.all([
    leadsDue(late, LATE_LIMIT), leadsDue(today, TODAY_LIMIT),
    db.lead.count({ where: { ...dueWhere, nextDue: { lt: tomorrow } } }),
    db.lead.count({ where: { ...leadWhere, nextDue: null } }),
    callsDue(late, LATE_LIMIT), callsDue(today, TODAY_LIMIT),
    db.task.count({ where: { ...callWhere, dueDate: { lt: tomorrow } } }),
    // Today's first, then the most recently late.
    db.task.findMany({
      where: { ...otherWhere, dueDate: { lt: tomorrow } },
      select: { id: true, title: true, type: true, dueDate: true, leadId: true, company: { select: { name: true } }, lead: { select: QUEUE_SELECT } },
      orderBy: [{ dueDate: "desc" }, { id: "asc" }], take: LATE_LIMIT,
    }),
    db.task.count({ where: { ...otherWhere, dueDate: { lt: tomorrow } } }),
  ]);

  const leads = [...lateLeads, ...todayLeads].map((l): TodayLead => ({ ...toQueueRow(l), asked: askedText(l) }));
  const calls = [...lateCalls, ...todayCalls];
  const built = buildToday({ leads, callbacks: calls.map(toCall) }, now);
  return {
    ...built, everyone, undated, taskTotal,
    tasks: tasks.map((t) => ({
      id: t.id, title: t.title, type: t.type, due: t.dueDate!, context: t.company?.name ?? (t.lead ? toQueueRow(t.lead).name : null),
    })),
    moreLeads: leadTotal - leads.length,
    moreCalls: callTotal - calls.length,
  };
}

function toCall(t: CallTask) {
  const booked = t.setMembership?.includes(CALLBACK_TAG) ?? false;
  const base = { taskId: t.id, due: t.dueDate!, title: t.title, leadId: t.leadId, booked };
  if (t.lead) return { ...base, lead: { ...toQueueRow(t.lead), asked: askedText(t.lead) }, href: `/leads/${t.lead.id}?from=ma` };
  // A call with no lead: the person on the task, else the company's first contact with a number.
  const contact = t.company?.contacts.find((c) => firstPhone(c.phone, c.person.phone));
  const p = t.person ?? contact?.person;
  const personName = p ? fullName(p.firstName, p.lastName) : null;
  const lead: TodayLead = {
    id: t.id, name: t.company?.name ?? personName ?? t.title, personName, role: null, town: t.company?.city ?? null,
    phone: t.person ? firstPhone(t.person.phone) : firstPhone(contact?.phone, contact?.person.phone),
    tier: null, attempts: 0, nextAction: null, nextDue: t.dueDate, status: null, asked: null,
  };
  return { ...base, lead, href: `/tasks/${t.id}` };
}
