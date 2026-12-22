import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { budapestMidnight } from "@/lib/reports/weekly";
import { getQueueTotal, queueWhere, toQueueRow, QUEUE_SELECT } from "../leads/queue/queue-data";
import { askedText, buildToday } from "./today";

const TENANT_ID = 1;
const LEAD_LIMIT = 50;
// ponytail: oldest first, so past this many open due tasks a call booked for today would be cut off;
// give callbacks their own query then.
const TASK_LIMIT = 300;
const LEAD_SELECT = { ...QUEUE_SELECT, message: true } as const;

/** Everything the Ma page shows for one user. Read only. */
export async function getToday(userId: number | null, now: Date) {
  // 36 hours past midnight is always tomorrow, also on the 23 and 25 hour days.
  const tomorrow = budapestMidnight(new Date(budapestMidnight(now).getTime() + 36 * 3_600_000));
  // Same rule as the lead list: someone who owns no open lead sees everyone's.
  const everyone = userId == null || (await getQueueTotal(userId)) === 0;
  const owner = everyone ? null : userId;
  const dueLeads = { ...queueWhere(owner, TENANT_ID), nextDue: { lt: tomorrow } };

  const [leads, leadTotal, undated, tasks] = await Promise.all([
    db.lead.findMany({
      where: dueLeads, select: LEAD_SELECT, orderBy: [{ nextDue: "asc" }, { createdAt: "asc" }], take: LEAD_LIMIT,
    }),
    db.lead.count({ where: dueLeads }),
    db.lead.count({ where: { ...queueWhere(owner, TENANT_ID), nextDue: null } }),
    db.task.findMany({
      where: {
        tenantId: TENANT_ID, status: { in: ["created", "not_started", "in_progress"] }, parentTaskId: null,
        dueDate: { lt: tomorrow },
        // Nobody's task is everybody's: an unassigned one must not vanish.
        ...(owner != null ? { OR: [{ assignedToId: owner }, { assignedToId: null }] } : {}),
      },
      select: {
        id: true, title: true, type: true, dueDate: true, leadId: true, setMembership: true,
        company: { select: { name: true } },
        lead: { select: { ...LEAD_SELECT, outcome: true } },
      },
      orderBy: { dueDate: "asc" }, take: TASK_LIMIT,
    }),
  ]);

  const toLead = (l: (typeof leads)[number]) => ({ ...toQueueRow(l), asked: askedText(l) });
  // The tag is tested here, not in SQL: set_membership is NULL on older rows and NOT (NULL has x) drops them.
  const isCallback = (t: (typeof tasks)[number]) => t.setMembership?.includes(CALLBACK_TAG) && t.lead?.outcome === "open";
  const today = buildToday({
    leads: leads.map(toLead),
    callbacks: tasks.filter(isCallback).map((t) => ({ taskId: t.id, due: t.dueDate!, lead: toLead(t.lead!) })),
    tasks: tasks.filter((t) => !isCallback(t)).map((t) => {
      const lead = t.lead ? toQueueRow(t.lead) : null;
      return { id: t.id, title: t.title, type: t.type, due: t.dueDate!, leadId: t.leadId, context: t.company?.name ?? lead?.name ?? null };
    }),
  }, now);
  return { ...today, everyone, undated, moreLeads: Math.max(0, leadTotal - leads.length) };
}
