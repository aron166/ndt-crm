import type { Prisma } from "@prisma/client";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";

const PLANNED_TAG = "w2_lifecycle"; // LIFECYCLE_TASK_TAG; service.ts imports this file

export interface AgreedStep { id: number; nextAction: string; nextDue: Date }

/**
 * What the customer already has a date for after `now`: a call back they agreed to (same rule as hot-reply.ts) or a visit.
 * A step we plan ourselves never takes the place of one that comes before it.
 */
export async function agreedAhead(tx: Prisma.TransactionClient, tenantId: number, leadId: number, now: Date): Promise<{ calls: AgreedStep[]; before: (due: Date) => AgreedStep | null }> {
  const open = await tx.task.findMany({
    where: { tenantId, leadId, type: { in: ["call", "meeting"] }, status: { in: ["created", "in_progress"] } },
    select: { id: true, title: true, type: true, dueDate: true, startsAt: true, bookingKind: true, setMembership: true },
  });
  const ahead = open.flatMap((t) => {
    const at = t.type === "meeting" ? t.startsAt ?? t.dueDate : t.dueDate;
    const agreed = t.type === "meeting" || t.setMembership?.includes(CALLBACK_TAG) || (!t.setMembership?.includes(PLANNED_TAG) && t.title.startsWith("Visszahívás"));
    if (!at || at <= now || !agreed) return [];
    // PROPOSAL copy
    const nextAction = t.type === "call" ? t.title.split(": ")[0] : t.bookingKind === "job" ? "Helyszíni munka" : "Demó";
    return [{ call: t.type === "call", step: { id: t.id, nextAction, nextDue: at } }];
  }).sort((a, b) => a.step.nextDue.getTime() - b.step.nextDue.getTime());
  return {
    calls: ahead.filter((t) => t.call).map((t) => t.step),
    before: (due) => (ahead[0] && ahead[0].step.nextDue < due ? ahead[0].step : null),
  };
}
