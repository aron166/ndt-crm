import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isLate } from "@/lib/due";
import { wholeDay } from "@/lib/day";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { isClosed, kindOf, PAUSED, stoodAt } from "@/lib/leads/kinds";
import { ALL_STAGES } from "@/lib/leads/lifecycle";
import { agreedMoments } from "@/lib/leads/step-due";
import { notHeldContact } from "@/lib/leads/reply-check";
import { budapestMidnight } from "@/lib/reports/weekly";
import { FACTS, factsOf, OPEN_WORK } from "@/lib/work/read";
import { dueOf } from "@/lib/work/work";

/**
 * What is late, by the address of the list that shows it: everyone's, because the lists open on everyone's. One rule for the
 * menu, the phone bar and the pages. Change it together with the list: a number beside a list counts what the list shows.
 * The menu asks on every page, so the database counts and only what it cannot decide is read.
 */
export async function lateCounts(tenantId: number, now: Date = new Date()): Promise<{ "/leads": number; "/tasks": number; "/work": number }> {
  // Replies waiting for a check are nobody's late call.
  const held = await doNotCallIds(tenantId);
  const [leads, tasks, jobs] = await Promise.all([lateLeads(tenantId, held, now), lateTasks(tenantId, held, now), lateWorks(tenantId, now)]);
  return { "/leads": leads, "/tasks": tasks, "/work": jobs };
}

/** isLate() in SQL: the hour has passed, and it is not today's day without an hour (stored as UTC midnight). */
const passed = (now: Date) => ({ lt: now, not: wholeDay(now) });

const closed = (status: string, stood: string | null = null) => isClosed({ kind: kindOf({ status, stood }) });
/** "ordered" is only in old rows. */
const CLOSED = [...ALL_STAGES, "ordered"].filter((s) => closed(s));
/** Only for these does the history decide the stage (kindOf): one that was paused after the yes is still a yes. */
const FROM_HISTORY = [PAUSED, "contacting"];

/** Whose step falls then: the rule of stepDue() in SQL. */
const stepAt = (at: Date | Prisma.DateTimeNullableFilter): Prisma.LeadWhereInput => ({ OR: [
  { status: PAUSED, recallDate: at }, { status: PAUSED, recallDate: null, nextDue: at }, { OR: [{ status: null }, { status: { not: PAUSED } }], nextDue: at },
] });

/** The open ones whose step was due before today, or today at an agreed hour that has passed. */
async function lateLeads(tenantId: number, held: number[], now: Date): Promise<number> {
  const today = budapestMidnight(now), missed = (await agreedMoments(tenantId, { between: [today, now] })).filter((m) => isLate(m.at, now));
  const late = { tenantId, id: { notIn: held }, outcome: { not: "lost" }, AND: [{ OR: [stepAt({ lt: today }), ...missed.map((m) => ({ id: m.leadId, ...stepAt(m.at) }))] }] } satisfies Prisma.LeadWhereInput;
  const [count, unsure] = await Promise.all([
    db.lead.count({ where: { ...late, OR: [{ status: null }, { status: { notIn: CLOSED } }] } }),
    db.lead.findMany({
      where: { ...late, status: { in: FROM_HISTORY }, statusHistory: { some: { toStatus: PAUSED, fromStatus: { in: CLOSED } } } },
      select: { status: true, statusHistory: { select: { fromStatus: true, toStatus: true, event: true, at: true }, orderBy: { id: "asc" } } },
    }),
  ]);
  return count - unsure.filter((l) => closed(l.status!, stoodAt(l.statusHistory))).length;
}

/** The rule of whenOfTask() and isLate() in SQL. */
async function lateTasks(tenantId: number, held: number[], now: Date): Promise<number> {
  const today = budapestMidnight(now), agreed = { startsAt: passed(now), type: "meeting" }, before = { dueDate: { lt: today } };
  return db.task.count({
    where: {
      tenantId, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null,
      AND: [notHeldContact(held), { OR: [
        // Spelled out for NULLs: NOT alone drops tasks with no type.
        { ...before, type: null }, { ...before, type: { not: "meeting" } }, { ...before, type: "meeting", startsAt: null },
        agreed, { type: "call", setMembership: { has: CALLBACK_TAG }, dueDate: passed(now) },
      ] }],
    },
  });
}

/** The open jobs past their day, and the bills past theirs. Only the dates are read, of those that can be late at all. */
async function lateWorks(tenantId: number, now: Date): Promise<number> {
  const rows = await db.work.findMany({
    where: { tenantId, ...OPEN_WORK, OR: [{ nextDue: { lt: now } }, { paymentDue: { lt: now }, invoicedAt: { not: null }, paidAt: null }, { tasks: { some: { type: "meeting", startsAt: { lt: now } } } }] },
    select: FACTS,
  });
  return rows.filter((w) => { const due = dueOf(factsOf(w, now), now); return due != null && isLate(due, now); }).length;
}
