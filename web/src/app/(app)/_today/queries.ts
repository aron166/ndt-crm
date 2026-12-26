import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { firstPhone } from "@/lib/phone";
import { budapestMidnight } from "@/lib/reports/weekly";
import { openChecks, type OpenCheck } from "@/lib/leads/do-not-call";
import { notHeldContact, replyText } from "@/lib/leads/reply-check";
import { fullName } from "@/lib/utils";
import { getQueueTotal, toQueueRow, QUEUE_SELECT } from "../leads/queue/queue-data";
import { askedText, buildToday, type TodayLead } from "./today";
import { currentTenantId } from "@/lib/access/current";
import { dueWorks } from "@/lib/work/read";

/** Per list, for what is already late. What is due today is never cut for a late one. */
const LATE_LIMIT = 50;
const TODAY_LIMIT = 200;
const LEAD_SELECT = { ...QUEUE_SELECT, message: true, recallDate: true } as const;
const PERSON = { select: { firstName: true, lastName: true, phone: true } } as const;
const contactsOf = (tenantId: number) => ({ where: { tenantId, endedAt: null }, orderBy: [{ isPrimary: "desc" }, { id: "asc" }] }) satisfies Prisma.ContactFindManyArgs;
const callSelect = (tenantId: number) => ({
  id: true, title: true, dueDate: true, leadId: true, setMembership: true,
  companyId: true, personId: true, workId: true, lead: { select: LEAD_SELECT },
  person: { select: { ...PERSON.select, contacts: { ...contactsOf(tenantId), select: { phone: true, companyId: true } } } },
  company: {
    select: {
      name: true, city: true,
      contacts: { ...contactsOf(tenantId), where: { ...contactsOf(tenantId).where, person: { deletedAt: null } }, select: { phone: true, person: PERSON } },
    },
  },
}) satisfies Prisma.TaskSelect;
type CallTask = Prisma.TaskGetPayload<{ select: ReturnType<typeof callSelect> }>;

/** Shown at once; the rest behind a link, whatever stage their lead is in. */
const CHECK_LIMIT = 5;
export interface ReplyCheck { id: number; name: string; personName: string | null; text: string | null; proposalId: number | null }

/** Replies waiting for a check, the newest first, each with what the person wrote last. */
async function getReplyChecks(open: OpenCheck[]): Promise<ReplyCheck[]> {
  const tenantId = await currentTenantId();
  const ids = open.map((c) => c.id);
  if (ids.length === 0) return [];
  const [leads, replies] = await Promise.all([
    db.lead.findMany({ where: { tenantId, id: { in: ids } }, select: LEAD_SELECT }),
    db.interaction.findMany({
      where: { tenantId, leadId: { in: ids }, type: "email", direction: "inbound" },
      select: { leadId: true, notes: true, occurredAt: true }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    }),
  ]);
  const last = new Map<number, (typeof replies)[number]>();
  for (const r of replies) if (r.leadId != null && !last.has(r.leadId)) last.set(r.leadId, r);
  const at = (id: number) => last.get(id)?.occurredAt.getTime() ?? 0;
  const checkOf = new Map(open.map((c) => [c.id, c]));
  return leads.sort((a, b) => at(b.id) - at(a.id) || b.id - a.id).map((l) => {
    const { id, name, personName } = toQueueRow(l);
    return { id, name, personName, text: checkOf.get(id)?.note ?? replyText(last.get(id)?.notes) ?? replyText(l.message), proposalId: checkOf.get(id)?.proposalId ?? null };
  });
}

/** Everything that is due for one user, for the dashboard. Read only. */
export async function getToday(userId: number | null, now: Date, allChecks = false) {
  const tenantId = await currentTenantId();
  const midnight = budapestMidnight(now);
  // 36 hours past midnight is always tomorrow, also on the 23 and 25 hour days.
  const tomorrow = budapestMidnight(new Date(midnight.getTime() + 36 * 3_600_000));
  const late = { lt: midnight };
  const today = { gte: midnight, lt: tomorrow };
  // Nobody's work is everybody's: an unassigned lead or task must not vanish.
  const mine = { OR: [...(userId != null ? [{ assignedToId: userId }] : []), { assignedToId: null }] };
  // Someone who owns no open lead sees everyone's leads (same rule as the lead list). Tasks stay their own.
  const [ownTotal, waiting] = await Promise.all([userId == null ? 0 : getQueueTotal(userId), openChecks(tenantId)]);
  const everyone = ownTotal === 0;
  const held = waiting.map((h) => h.id);
  const toCheck = waiting.filter((h) => everyone || h.assignedToId == null || h.assignedToId === userId);
  const dueWhere: Prisma.LeadWhereInput = {
    AND: [{ tenantId, outcome: "open", convertedDealId: null, id: { notIn: held } }, ...(everyone ? [] : [mine])],
  };
  const taskWhere: Prisma.TaskWhereInput = {
    tenantId, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null, ...mine,
  };
  const callWhere: Prisma.TaskWhereInput = { ...taskWhere, type: "call", AND: [notHeldContact(held)] };
  // NOT (type = 'call') would drop rows with no type at all.
  // A visit of a job is shown as that job.
  const otherWhere: Prisma.TaskWhereInput = { AND: [taskWhere, { workId: null }, notHeldContact(held), { OR: [{ type: null }, { type: { not: "call" } }] }] };

  // A parked (recall) lead is due on its recall date: its nextDue is only the day it was parked.
  type Range = { lt: Date; gte?: Date };
  const active = (nextDue: Range): Prisma.LeadWhereInput =>
    ({ AND: [dueWhere, { OR: [{ status: null }, { status: { not: "recall" } }, { recallDate: null }] }], nextDue });
  const parked = (recallDate: Range): Prisma.LeadWhereInput => ({ AND: [dueWhere], status: "recall", recallDate });
  // Newest first, so what the limit cuts is the oldest backlog and never yesterday's call.
  const leadsDue = async (range: Range, take: number) => (await Promise.all([
    db.lead.findMany({ where: active(range), select: LEAD_SELECT, orderBy: [{ nextDue: "desc" }, { id: "desc" }], take }),
    db.lead.findMany({ where: parked(range), select: LEAD_SELECT, orderBy: [{ recallDate: "desc" }, { id: "desc" }], take }),
  ])).flat();
  const callsDue = (dueDate: Range, take: number) =>
    db.task.findMany({ where: { ...callWhere, dueDate }, select: callSelect(tenantId), orderBy: [{ dueDate: "desc" }, { id: "desc" }], take });

  const [lateLeads, todayLeads, leadTotal, undated, undatedParked, lateCalls, todayCalls, callTotal, tasks, taskTotal, checks, jobs] = await Promise.all([
    leadsDue(late, LATE_LIMIT), leadsDue(today, TODAY_LIMIT),
    db.lead.count({ where: { OR: [active({ lt: tomorrow }), parked({ lt: tomorrow })] } }),
    // No date at all: on no list, so at least counted. Parked ones apart, they are on their own page.
    db.lead.count({ where: { AND: [dueWhere, { OR: [{ status: null }, { status: { not: "recall" } }] }], nextDue: null } }),
    db.lead.count({ where: { AND: [dueWhere], status: "recall", nextDue: null, recallDate: null } }),
    callsDue(late, LATE_LIMIT), callsDue(today, TODAY_LIMIT),
    db.task.count({ where: { ...callWhere, dueDate: { lt: tomorrow } } }),
    // Today's first, then the most recently late: what the limit cuts is the oldest backlog.
    db.task.findMany({
      where: { ...otherWhere, dueDate: { lt: tomorrow } },
      select: { id: true, title: true, type: true, dueDate: true, startsAt: true, leadId: true, workId: true, companyId: true, personId: true, company: { select: { name: true } }, person: { select: { firstName: true, lastName: true } }, lead: { select: QUEUE_SELECT } },
      orderBy: [{ dueDate: "desc" }, { id: "asc" }], take: TODAY_LIMIT,
    }),
    db.task.count({ where: { ...otherWhere, dueDate: { lt: tomorrow } } }),
    getReplyChecks(toCheck),
    dueWorks(tenantId, userId, now),
  ]);

  const leads = [...lateLeads, ...todayLeads].map((l): TodayLead => ({ ...toQueueRow(l), nextDue: l.status === "recall" ? l.recallDate ?? l.nextDue : l.nextDue, asked: askedText(l) }));
  const calls = [...lateCalls, ...todayCalls];
  const built = buildToday({ leads, callbacks: calls.map(toCall) }, now);
  return {
    ...built, jobs, checks: allChecks ? checks : checks.slice(0, CHECK_LIMIT), moreChecks: allChecks ? 0 : Math.max(0, checks.length - CHECK_LIMIT), everyone, undated, undatedParked,
    tasks: tasks.map((t) => ({
      id: t.id, title: t.title, type: t.type, due: t.dueDate!, startsAt: t.startsAt, leadId: t.leadId, companyId: t.companyId, personId: t.personId, context: t.company?.name ?? (t.lead ? toQueueRow(t.lead).name : t.person ? fullName(t.person.firstName, t.person.lastName) : null),
      href: customerHref(t) ?? `/tasks/${t.id}`,
    })),
    checkTotal: checks.length, moreTasks: taskTotal - tasks.length,
    moreLeads: leadTotal - leads.length,
    moreCalls: callTotal - calls.length,
  };
}

/** The next step of a customer with no opportunity stands on their page: that is where it is done and the one after it set. */
const customerHref = (t: { leadId: number | null; workId: number | null; companyId: number | null; personId: number | null }): string | null =>
  t.leadId != null || t.workId != null ? null : t.companyId != null ? `/companies/${t.companyId}` : t.personId != null ? `/persons/${t.personId}` : null;

function toCall(t: CallTask) {
  const booked = t.setMembership?.includes(CALLBACK_TAG) ?? false;
  const base = { taskId: t.id, due: t.dueDate!, title: t.title, leadId: t.leadId, booked };
  if (t.lead) return { ...base, lead: { ...toQueueRow(t.lead), asked: askedText(t.lead) }, href: `/leads/${t.lead.id}?from=ma` };
  // A call with no lead: the person on the task, else the company's first contact with a number.
  const contact = t.company?.contacts.find((c) => firstPhone(c.phone, c.person.phone));
  // Their number at this company, then their own, then the one another company has for them.
  const here = t.person?.contacts.filter((c) => c.companyId === t.companyId) ?? [];
  const elsewhere = t.person?.contacts.filter((c) => c.companyId !== t.companyId) ?? [];
  const p = t.person ?? contact?.person;
  const personName = p ? fullName(p.firstName, p.lastName) : null;
  const lead: TodayLead = {
    id: t.id, name: t.company?.name ?? personName ?? t.title, personName, role: null, town: t.company?.city ?? null,
    phone: t.person ? firstPhone(...here.map((c) => c.phone), t.person.phone, ...elsewhere.map((c) => c.phone)) : firstPhone(contact?.phone, contact?.person.phone),
    tier: null, attempts: 0, nextAction: null, nextDue: t.dueDate, status: null, asked: null,
  };
  return { ...base, lead, href: customerHref(t) ?? `/tasks/${t.id}` };
}
