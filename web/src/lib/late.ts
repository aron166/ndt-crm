import { db } from "@/lib/db";
import { budapestDay } from "@/lib/day";
import { isLate } from "@/lib/due";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { isClosed } from "@/lib/leads/kinds";
import { notHeldContact } from "@/lib/leads/reply-check";
import { standings } from "@/lib/opportunities/standing";
import { OPEN_WORK, works } from "@/lib/work/read";

/**
 * What is late, by the address of the list that shows it: everyone's, because the lists open on everyone's. One rule for the
 * menu, the phone bar and the pages. Change it together with the list: a number beside a list counts what the list shows.
 */
export async function lateCounts(tenantId: number, now: Date = new Date()): Promise<{ "/leads": number; "/tasks": number; "/work": number }> {
  // Replies waiting for a check are nobody's late call.
  const held = await doNotCallIds(tenantId);
  const [leads, tasks, jobs] = await Promise.all([lateLeads(tenantId, held, now), lateTasks(tenantId, held, now), works(tenantId, OPEN_WORK, now)]);
  return { "/leads": leads, "/tasks": tasks, "/work": jobs.filter((w) => w.due && isLate(w.due, now)).length };
}

/** The open ones whose step has passed. The stage is read as the table reads it: from the offers and the history too. */
async function lateLeads(tenantId: number, held: number[], now: Date): Promise<number> {
  const passed = await db.lead.findMany({
    where: { tenantId, id: { notIn: held }, outcome: { not: "lost" }, nextDue: { lt: now } }, select: { id: true, status: true, outcome: true, nextDue: true },
  });
  const late = passed.filter((l) => isLate(l.nextDue!, now));
  const standing = await standings(tenantId, late);
  return late.filter((l) => !isClosed(standing.get(l.id)!)).length;
}

/** A task is late from the day after: its hour is a wish, its day is not. */
async function lateTasks(tenantId: number, held: number[], now: Date): Promise<number> {
  const passed = await db.task.findMany({
    where: { tenantId, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null, dueDate: { lt: now }, AND: [notHeldContact(held)] }, select: { dueDate: true },
  });
  return passed.filter((t) => budapestDay(t.dueDate!) < budapestDay(now)).length;
}
