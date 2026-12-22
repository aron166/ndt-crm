import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { firstPhone } from "@/lib/phone";
import { budapestMidnight } from "@/lib/reports/weekly";
import { heldReplies, notHeldContact, replyText, type HeldReply } from "@/lib/leads/reply-check";
import { fullName } from "@/lib/utils";
import { getQueueTotal, toQueueRow, QUEUE_SELECT } from "../leads/queue/queue-data";
import { askedText, buildToday, type TodayLead } from "./today";

const TENANT_ID = 1;
/** Per list, for what is already late. What is due today is never cut for a late one. */
const LATE_LIMIT = 50;
const TODAY_LIMIT = 200;
const LEAD_SELECT = { ...QUEUE_SELECT, message: true, recallDate: true } as const;
const PERSON = { select: { firstName: true, lastName: true, phone: true } } as const;
const CONTACTS = { where: { tenantId: TENANT_ID, endedAt: null }, orderBy: [{ isPrimary: "desc" }, { id: "asc" }] } satisfies Prisma.ContactFindManyArgs;
const CALL_SELECT = {
  id: true, title: true, dueDate: true, leadId: true, setMembership: true,
  companyId: true, lead: { select: LEAD_SELECT },
  person: { select: { ...PERSON.select, contacts: { ...CONTACTS, select: { phone: true, companyId: true } } } },
  company: {
    select: {
      name: true, city: true,
      contacts: { ...CONTACTS, where: { ...CONTACTS.where, person: { deletedAt: null } }, select: { phone: true, person: PERSON } },
    },
  },
} satisfies Prisma.TaskSelect;
type CallTask = Prisma.TaskGetPayload<{ select: typeof CALL_SELECT }>;

/** Shown on Ma at once; the rest behind a link there, whatever stage their lead is in. */
const CHECK_LIMIT = 5;
export interface ReplyCheck { id: number; name: string; personName: string | null; text: string | null; saidNo: boolean }

/** Replies waiting for a check, the newest first, each with what the person wrote last, or with the no it is about. */
async function getReplyChecks(waiting: HeldReply[]): Promise<ReplyCheck[]> {
  const ids = waiting.map((h) => h.id);
  if (ids.length === 0) return [];
  const no = new Map(waiting.flatMap((h) => (h.no ? [[h.id, h.no] as const] : [])));
  const [leads, replies] = await Promise.all([
    db.lead.findMany({ where: { tenantId: TENANT_ID, id: { in: ids } }, select: LEAD_SELECT }),
    db.interaction.findMany({
      where: { tenantId: TENANT_ID, type: "email", direction: "inbound", OR: [{ leadId: { in: ids } }, { callId: { in: [...no.values()] } }] },
      select: { leadId: true, callId: true, notes: true, occurredAt: true }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    }),
  ]);
  const last = new Map<number, (typeof replies)[number]>();
  for (const r of replies) if (r.leadId != null && !last.has(r.leadId)) last.set(r.leadId, r);
  // The no itself, though it may be saved on another lead of the same person.
  const byCallId = new Map(replies.map((r) => [r.callId, r]));
  for (const [id, key] of no) { const r = byCallId.get(key); if (r) last.set(id, r); }
  const at = (id: number) => last.get(id)?.occurredAt.getTime() ?? 0;
  return leads.sort((a, b) => at(b.id) - at(a.id) || b.id - a.id).map((l) => {
    const { id, name, personName } = toQueueRow(l);
    return { id, name, personName, text: replyText(last.get(id)?.notes) ?? replyText(l.message), saidNo: no.has(id) };
  });
}

/** Everything the Ma page shows for one user. Read only. */
export async function getToday(userId: number | null, now: Date, allChecks = false) {
  const midnight = budapestMidnight(now);
  // 36 hours past midnight is always tomorrow, also on the 23 and 25 hour days.
  const tomorrow = budapestMidnight(new Date(midnight.getTime() + 36 * 3_600_000));
  const late = { lt: midnight };
  const today = { gte: midnight, lt: tomorrow };
  // Nobody's work is everybody's: an unassigned lead or task must not vanish.
  const mine = { OR: [...(userId != null ? [{ assignedToId: userId }] : []), { assignedToId: null }] };
  // Someone who owns no open lead sees everyone's leads (same rule as the lead list). Tasks stay their own.
  const [ownTotal, waiting] = await Promise.all([userId == null ? 0 : getQueueTotal(userId), heldReplies(TENANT_ID)]);
  const everyone = ownTotal === 0;
  const held = waiting.map((h) => h.id);
  const toCheck = waiting.filter((h) => everyone || h.assignedToId == null || h.assignedToId === userId);
  const dueWhere: Prisma.LeadWhereInput = {
    AND: [{ tenantId: TENANT_ID, outcome: "open", convertedDealId: null, id: { notIn: held } }, ...(everyone ? [] : [mine])],
  };
  const taskWhere: Prisma.TaskWhereInput = {
    tenantId: TENANT_ID, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null, ...mine,
  };
  const callWhere: Prisma.TaskWhereInput = { ...taskWhere, type: "call", AND: [notHeldContact(held)] };
  // NOT (type = 'call') would drop rows with no type at all.
  const otherWhere: Prisma.TaskWhereInput = { AND: [taskWhere, notHeldContact(held), { OR: [{ type: null }, { type: { not: "call" } }] }] };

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
    db.task.findMany({ where: { ...callWhere, dueDate }, select: CALL_SELECT, orderBy: [{ dueDate: "desc" }, { id: "desc" }], take });

  const [lateLeads, todayLeads, leadTotal, undated, undatedParked, lateCalls, todayCalls, callTotal, tasks, taskTotal, checks] = await Promise.all([
    leadsDue(late, LATE_LIMIT), leadsDue(today, TODAY_LIMIT),
    db.lead.count({ where: { OR: [active({ lt: tomorrow }), parked({ lt: tomorrow })] } }),
    // No date at all: on no list, so at least counted. Parked ones apart, they are on their own page.
    db.lead.count({ where: { AND: [dueWhere, { OR: [{ status: null }, { status: { not: "recall" } }] }], nextDue: null } }),
    db.lead.count({ where: { AND: [dueWhere], status: "recall", nextDue: null, recallDate: null } }),
    callsDue(late, LATE_LIMIT), callsDue(today, TODAY_LIMIT),
    db.task.count({ where: { ...callWhere, dueDate: { lt: tomorrow } } }),
    // Today's first, then the most recently late.
    db.task.findMany({
      where: { ...otherWhere, dueDate: { lt: tomorrow } },
      select: { id: true, title: true, type: true, dueDate: true, leadId: true, company: { select: { name: true } }, lead: { select: QUEUE_SELECT } },
      orderBy: [{ dueDate: "desc" }, { id: "asc" }], take: LATE_LIMIT,
    }),
    db.task.count({ where: { ...otherWhere, dueDate: { lt: tomorrow } } }),
    getReplyChecks(toCheck),
  ]);

  const leads = [...lateLeads, ...todayLeads].map((l): TodayLead => ({ ...toQueueRow(l), nextDue: l.status === "recall" ? l.recallDate ?? l.nextDue : l.nextDue, asked: askedText(l) }));
  const calls = [...lateCalls, ...todayCalls];
  const built = buildToday({ leads, callbacks: calls.map(toCall) }, now);
  return {
    ...built, checks: allChecks ? checks : checks.slice(0, CHECK_LIMIT), moreChecks: allChecks ? 0 : Math.max(0, checks.length - CHECK_LIMIT), everyone, undated, undatedParked, taskTotal,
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
  return { ...base, lead, href: `/tasks/${t.id}` };
}
