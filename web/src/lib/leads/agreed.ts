import type { Prisma } from "@prisma/client";
import { isSiteVisit } from "@/lib/booking/priority";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { entryTasks } from "./lifecycle";

const PLANNED_TAG = "w2_lifecycle"; // LIFECYCLE_TASK_TAG; service.ts imports this file

const RECALL_CALL = entryTasks("recall", "call_not_now", new Date(0), { recallDate: new Date(0) })[0].title;

/**
 * An hour agreed with the customer (same rule as hot-reply.ts), not a planned follow-up and not a task a rule made. "Később
 * hívjam" parks the lead for that hour, and the call it makes carries our own tag: while the lead is parked for it, it counts.
 */
export function isAgreedCall(t: { title: string; setMembership: string[] | null }, lead: { status: string | null; recallReason: string | null } | null): boolean {
  if (t.setMembership?.includes(CALLBACK_TAG)) return true;
  if (!t.setMembership?.includes(PLANNED_TAG)) return t.title.startsWith("Visszahívás");
  return lead?.status === "recall" && lead.recallReason === "timing" && t.title.split(": ")[0] === RECALL_CALL;
}

export interface AgreedStep { id: number; nextAction: string; nextDue: Date }

/**
 * What the customer already has a date for after `now`: a call back they agreed to (same rule as hot-reply.ts) or a visit.
 * A step we plan ourselves never takes the place of one that comes before it.
 */
export async function agreedAhead(tx: Prisma.TransactionClient, tenantId: number, leadId: number, now: Date): Promise<{ calls: AgreedStep[]; before: (due: Date) => AgreedStep | null }> {
  const lead = await tx.lead.findFirst({ where: { id: leadId, tenantId }, select: { status: true, recallReason: true } });
  const open = await tx.task.findMany({
    where: { tenantId, leadId, type: { in: ["call", "meeting"] }, status: { in: ["created", "in_progress"] } },
    select: { id: true, title: true, type: true, dueDate: true, startsAt: true, bookingKind: true, setMembership: true },
  });
  const ahead = open.flatMap((t) => {
    const at = t.type === "meeting" ? t.startsAt ?? t.dueDate : t.dueDate;
    const agreed = t.type === "meeting" || isAgreedCall(t, lead);
    if (!at || at <= now || !agreed) return [];
    // PROPOSAL copy
    const nextAction = t.type === "call" ? t.title.split(": ")[0] : isSiteVisit(t.bookingKind) ? "Helyszíni munka" : "Demó";
    return [{ call: t.type === "call", step: { id: t.id, nextAction, nextDue: at } }];
  }).sort((a, b) => a.step.nextDue.getTime() - b.step.nextDue.getTime());
  return {
    calls: ahead.filter((t) => t.call).map((t) => t.step),
    before: (due) => (ahead[0] && ahead[0].step.nextDue < due ? ahead[0].step : null),
  };
}
