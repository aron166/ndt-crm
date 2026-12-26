import { db } from "@/lib/db";
import { Refused } from "@/lib/work/accept";
import { isOpenStage, RECALL_REASONS, type LeadTransition, type RecallReason } from "./lifecycle";
import { PAUSED, PAUSED_EVENT, RESUMED_EVENT } from "./kinds";
import { changeLeadStatus, LIFECYCLE_TASK_TAG, wakesToStage, type LeadCtx } from "./service";

// "Paused until a date" (V2 spec-changes, fix 3). A marker, not a stage: it keeps where the opportunity stood, takes it off the
// daily list and brings it back there on the date. A pause always has a date and a reason.

type Result = { success: true } | { error: string };
const OPEN = ["created", "in_progress"];
const VISIT_FIRST = "There is a visit booked before that day. Move or cancel it first";

export async function pauseLead(leadId: number, p: { until: Date; reason: RecallReason; note?: string | null }, ctx: LeadCtx): Promise<Result> {
  const now = new Date();
  if (Number.isNaN(p.until.getTime()) || p.until <= now) return { error: "Choose a day ahead" };
  if (!RECALL_REASONS.includes(p.reason)) return { error: "Say why it waits" };
  const lead = await db.lead.findFirst({ where: { id: leadId, tenantId: ctx.tenantId }, select: { status: true, outcome: true, convertedDealId: true, assignedToId: true } });
  if (!lead) return { error: "Lead not found" };
  const from = lead.status ?? "new";
  if (lead.outcome !== "open" || lead.convertedDealId != null || !isOpenStage(from)) return { error: "Only an open opportunity can be paused" };
  if (await db.work.findFirst({ where: { tenantId: ctx.tenantId, leadId, kind: "demo", doneAt: null, cancelledAt: null }, select: { id: true } })) {
    return { error: "A demo is agreed. Finish or cancel it on its own page first" };
  }
  const again = from === PAUSED;
  const r = await changeLeadStatus(leadId, PAUSED, ctx, {
    transition: { from, event: PAUSED_EVENT, to: PAUSED, action: null }, ownerId: lead.assignedToId ?? ctx.userId,
    recallDate: p.until, recallReason: p.reason, note: p.note, ...(again ? { nextDue: p.until } : {}),
    first: async (tx) => {
      const of = { tenantId: ctx.tenantId, leadId, status: { in: OPEN } };
      if (await tx.task.findFirst({ where: { ...of, type: "meeting", startsAt: { gt: now, lte: p.until } }, select: { id: true } })) throw new Refused(VISIT_FIRST);
      // The call it waits for moves with the date; every other call before that day is off.
      if (again) await tx.task.updateMany({ where: { ...of, type: "call", setMembership: { has: LIFECYCLE_TASK_TAG } }, data: { dueDate: p.until } });
      await tx.task.updateMany({ where: { ...of, type: "call", OR: [{ dueDate: null }, { dueDate: { lt: p.until } }] }, data: { status: "cancelled" } });
    },
  });
  return "error" in r ? r : { success: true };
}

/** They called back early, or we want to go on: at the stage it stood, due now. */
export async function resumeLead(leadId: number, ctx: LeadCtx): Promise<Result> {
  const lead = await db.lead.findFirst({ where: { id: leadId, tenantId: ctx.tenantId }, select: { status: true, outcome: true, assignedToId: true } });
  if (!lead) return { error: "Lead not found" };
  if (lead.status !== PAUSED || lead.outcome !== "open") return { error: "It is not paused" };
  const transition: LeadTransition = { from: PAUSED, event: RESUMED_EVENT, to: await wakesToStage(db, ctx.tenantId, leadId), action: null };
  const r = await changeLeadStatus(leadId, transition.to, ctx, { transition, ownerId: lead.assignedToId ?? ctx.userId, keepAgreed: true, fireAutomations: false });
  return "error" in r ? r : { success: true };
}
