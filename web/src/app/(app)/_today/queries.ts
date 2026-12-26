import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { firstPhone } from "@/lib/phone";
import { budapestMidnight } from "@/lib/reports/weekly";
import { openChecks, type OpenCheck } from "@/lib/leads/do-not-call";
import { notHeldContact, replyText } from "@/lib/leads/reply-check";
import { familyFirst } from "@/lib/utils";
import { getQueueTotal, toQueueRow, QUEUE_SELECT } from "../leads/queue/queue-data";
import { DAYS_AHEAD } from "@/lib/dashboard/coming";
import { askedText, buildToday, dueFirst, type TodayLead } from "./today";
import { currentTenantId } from "@/lib/access/current";

/** Whose work: my own and nobody's, or everyone's. */
export type Who = "mine" | "all";

/** Per list, for what is already late. What is due today is never cut for a late one. */
const LATE_LIMIT = 50;
const TODAY_LIMIT = 200;
const LEAD_SELECT = { ...QUEUE_SELECT, message: true, recallDate: true } as const;
const PERSON = { select: { firstName: true, lastName: true, phone: true } } as const;
const contactsOf = (tenantId: number) => ({ where: { tenantId, endedAt: null }, orderBy: [{ isPrimary: "desc" }, { id: "asc" }] }) satisfies Prisma.ContactFindManyArgs;
const taskSelect = (tenantId: number) => ({
  id: true, title: true, type: true, dueDate: true, startsAt: true, leadId: true, setMembership: true,
  companyId: true, personId: true, workId: true, lead: { select: LEAD_SELECT },
  person: { select: { ...PERSON.select, contacts: { ...contactsOf(tenantId), select: { phone: true, companyId: true } } } },
  company: {
    select: {
      name: true, city: true,
      contacts: { ...contactsOf(tenantId), where: { ...contactsOf(tenantId).where, person: { deletedAt: null } }, select: { phone: true, person: PERSON } },
    },
  },
}) satisfies Prisma.TaskSelect;
type TaskFull = Prisma.TaskGetPayload<{ select: ReturnType<typeof taskSelect> }>;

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

/** Everything that is due, and the tasks of the days after, for the dashboard. Read only. `who`: not chosen = the person's own, or everyone's when they own no open opportunity. */
export async function getToday(userId: number | null, now: Date, allChecks = false, who?: Who) {
  const tenantId = await currentTenantId();
  const midnight = budapestMidnight(now);
  // 36 hours past midnight is always tomorrow, also on the 23 and 25 hour days.
  const tomorrow = budapestMidnight(new Date(midnight.getTime() + 36 * 3_600_000)), end = new Date(tomorrow.getTime() + (DAYS_AHEAD + 1) * 86_400_000);
  const [ownTotal, waiting] = await Promise.all([who || userId == null ? 0 : getQueueTotal(userId), openChecks(tenantId)]);
  const everyone = who ? who === "all" : ownTotal === 0;
  // Nobody's work is everybody's: an unassigned lead or task must not vanish.
  const owner = everyone ? {} : { OR: [...(userId != null ? [{ assignedToId: userId }] : []), { assignedToId: null }] };
  const held = waiting.map((h) => h.id);

  // First only what decides (when, what kind), of everything; then the rows that are shown, read in full, once.
  const [leadMarks, taskMarks, checks] = await Promise.all([
    db.lead.findMany({
      where: { AND: [{ tenantId, outcome: "open", convertedDealId: null, id: { notIn: held } }, owner] },
      select: { id: true, status: true, nextDue: true, recallDate: true }, orderBy: { id: "desc" },
    }),
    db.task.findMany({
      where: { tenantId, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null, dueDate: { lt: end }, AND: [owner, notHeldContact(held)] },
      select: { id: true, type: true, dueDate: true, startsAt: true, workId: true }, orderBy: { id: "asc" },
    }),
    getReplyChecks(waiting.filter((h) => everyone || h.assignedToId == null || h.assignedToId === userId)),
  ]);

  const dated = leadMarks.map((l) => ({ id: l.id, paused: l.status === "recall", due: dueOf(l) }));
  const leadsDue = dated.flatMap(({ id, due }) => (due && due < tomorrow ? [{ id, due }] : []));
  const marks = taskMarks.map((t) => ({ id: t.id, call: t.type === "call", ofJob: t.workId != null, due: t.dueDate!, at: (t.type === "meeting" && t.startsAt) || t.dueDate! }));
  const callsDue = marks.filter((t) => t.call && t.due < tomorrow), othersDue = marks.filter((t) => !t.call && !t.ofJob && t.due < tomorrow);
  const pick = (due: { id: number; due: Date }[]) => { const { today, late } = dueFirst(due, midnight, now); return [...today.slice(0, TODAY_LIMIT), ...late.slice(0, LATE_LIMIT)].map((x) => x.id); };
  const { today, late } = dueFirst(othersDue, midnight, now);
  const ids = {
    leads: pick(leadsDue), calls: pick(callsDue), others: [...today, ...late].slice(0, TODAY_LIMIT).map((t) => t.id),
    // A visit of a job is shown as that job.
    ahead: marks.filter((t) => !t.ofJob && (t.due >= tomorrow || t.at >= tomorrow)).map((t) => t.id),
  };
  const [leadRows, taskRows] = await Promise.all([
    db.lead.findMany({ where: { tenantId, id: { in: ids.leads } }, select: LEAD_SELECT }),
    db.task.findMany({ where: { tenantId, id: { in: [...ids.calls, ...ids.others, ...ids.ahead] } }, select: taskSelect(tenantId) }),
  ]);
  const inOrder = <T extends { id: number }>(rows: T[]) => { const by = new Map(rows.map((r) => [r.id, r])); return (of: number[]) => of.flatMap((id) => by.get(id) ?? []); };
  const leads = inOrder(leadRows)(ids.leads.toSorted((a, b) => b - a)).map((l): TodayLead => ({ ...toQueueRow(l), nextDue: dueOf(l), asked: askedText(l) }));
  const task = inOrder(taskRows), calls = task(ids.calls);
  return {
    ...buildToday({ leads, callbacks: calls.map(toCall) }, now),
    checks: allChecks ? checks : checks.slice(0, CHECK_LIMIT), moreChecks: allChecks ? 0 : Math.max(0, checks.length - CHECK_LIMIT), checkTotal: checks.length,
    everyone,
    // No date at all: on no list, so at least counted. Paused ones apart, they are on their own page.
    undated: dated.filter((l) => !l.due && !l.paused).length, undatedParked: dated.filter((l) => !l.due && l.paused).length,
    tasks: task(ids.others).map(toTask), ahead: task(ids.ahead).map(toTask),
    moreTasks: othersDue.length - ids.others.length, moreLeads: leadsDue.length - ids.leads.length, moreCalls: callsDue.length - ids.calls.length,
  };
}

/** A paused lead is due on its recall date: its nextDue is only the day it was paused. */
const dueOf = (l: { status: string | null; nextDue: Date | null; recallDate: Date | null }) => (l.status === "recall" ? l.recallDate ?? l.nextDue : l.nextDue);
const isBooked = (t: { setMembership: string[] }) => t.setMembership?.includes(CALLBACK_TAG) ?? false; // NULL in old rows

const toTask = (t: TaskFull) => ({
  id: t.id, title: t.title, type: t.type, due: t.dueDate!, startsAt: t.startsAt, leadId: t.leadId, companyId: t.companyId, personId: t.personId, booked: isBooked(t),
  context: t.company?.name ?? (t.lead ? toQueueRow(t.lead).name : familyFirst(t.person)), href: customerHref(t) ?? `/tasks/${t.id}`,
});

/** The next step of a customer with no opportunity stands on their page: that is where it is done and the one after it set. */
const customerHref = (t: { leadId: number | null; workId: number | null; companyId: number | null; personId: number | null }): string | null =>
  t.leadId != null || t.workId != null ? null : t.companyId != null ? `/companies/${t.companyId}` : t.personId != null ? `/persons/${t.personId}` : null;

function toCall(t: TaskFull) {
  const base = { taskId: t.id, due: t.dueDate!, title: t.title, leadId: t.leadId, booked: isBooked(t) };
  if (t.lead) return { ...base, lead: { ...toQueueRow(t.lead), asked: askedText(t.lead) }, href: `/leads/${t.lead.id}?from=ma` };
  // A call with no lead: the person on the task, else the company's first contact with a number.
  const contact = t.company?.contacts.find((c) => firstPhone(c.phone, c.person.phone));
  // Their number at this company, then their own, then the one another company has for them.
  const here = t.person?.contacts.filter((c) => c.companyId === t.companyId) ?? [];
  const elsewhere = t.person?.contacts.filter((c) => c.companyId !== t.companyId) ?? [];
  const p = t.person ?? contact?.person;
  const personName = familyFirst(p);
  const lead: TodayLead = {
    id: t.id, name: t.company?.name ?? personName ?? t.title, personName, role: null, town: t.company?.city ?? null,
    phone: t.person ? firstPhone(...here.map((c) => c.phone), t.person.phone, ...elsewhere.map((c) => c.phone)) : firstPhone(contact?.phone, contact?.person.phone),
    tier: null, attempts: 0, nextAction: null, nextDue: t.dueDate, status: null, asked: null,
  };
  return { ...base, lead, href: customerHref(t) ?? `/tasks/${t.id}` };
}
