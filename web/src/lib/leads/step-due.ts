import { db } from "@/lib/db";
import { stepDue, whenOfTask, type StepOn } from "@/lib/due";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";

export interface AgreedMoment { leadId: number; at: Date }

/** The hours agreed with the customers of opportunities: the open call backs and booked meetings. `between`: only those from the first moment up to the second. */
export async function agreedMoments(tenantId: number, { ids, between }: { ids?: number[]; between?: [Date, Date] } = {}): Promise<AgreedMoment[]> {
  const at = between ? { gte: between[0], lt: between[1] } : { not: null };
  const tasks = await db.task.findMany({
    where: {
      tenantId, leadId: ids ? { in: ids } : { not: null }, status: { in: ["created", "not_started", "in_progress"] },
      OR: [{ type: "meeting", startsAt: at }, { type: "call", setMembership: { has: CALLBACK_TAG }, dueDate: at }],
    },
    select: { leadId: true, type: true, dueDate: true, startsAt: true, setMembership: true },
  });
  return tasks.map((t) => ({ leadId: t.leadId!, at: whenOfTask(t).at! }));
}

/** When the next step of each of these opportunities falls (stepDue in lib/due.ts). Every list that shows or counts them asks here. Without `ids`: any of the business. */
export async function stepDues(tenantId: number, ids?: number[]): Promise<(l: StepOn & { id: number }) => Date | null> {
  const agreed = new Map<number, Set<number>>();
  if (ids?.length !== 0) for (const { leadId, at } of await agreedMoments(tenantId, { ids })) agreed.set(leadId, (agreed.get(leadId) ?? new Set()).add(at.getTime()));
  return (l) => stepDue(l, agreed.get(l.id));
}
