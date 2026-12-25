import { salesRules } from "@/lib/sales-setup";
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { budapestDay } from "@/lib/day";
import { stampActor } from "@/lib/leads/actor-stamp";
import { worksInTenant } from "@/lib/access/membership";
import { addWorkdays } from "@/lib/leads/lifecycle";
import { changeLeadStatus, type LeadCtx } from "@/lib/leads/service";
import { Refused } from "./accept";
import { FACTS, factsOf } from "./read";
import { dueAfter, isFinished, isFree, lastStep, visitIsDue, type WorkFacts } from "./work";

// The steps of a job, one transaction each: read under a lock, checked, written, and told in its history (work_events).
// Only a person takes a step. Nothing here sends anything to the customer.

type Result<T = object> = ({ success: true } & T) | { error: string };
type Tx = Prisma.TransactionClient;
export const NOTE_MAX = 2000;
const NOT_FOUND = "Job not found";
const OVER = "This job is over";

export interface LockedWork { id: number; leadId: number; quoteId: number | null; facts: WorkFacts }
type Patch = Omit<Prisma.WorkUncheckedUpdateInput, "nextDue"> & { nextDue?: Date };
interface Step { event: string; note?: string | null; data: Patch }

/** One job under a lock: of two steps at once the second one sees the first. */
export async function lockWork(tx: Tx, tenantId: number, id: number, now: Date): Promise<LockedWork> {
  await tx.$queryRaw`SELECT "id" FROM "works" WHERE "id" = ${id} AND "tenant_id" = ${tenantId} FOR UPDATE`;
  const w = await tx.work.findFirst({ where: { id, tenantId }, select: { ...FACTS, leadId: true, quoteId: true } });
  if (!w) throw new Refused(NOT_FOUND);
  return { id: w.id, leadId: w.leadId, quoteId: w.quoteId, facts: factsOf(w, now) };
}

/** Writes a step: what changed, the day the next one is due, and the line in the history. */
export async function writeStep(tx: Tx, tenantId: number, userId: number | null, w: LockedWork, s: Step, now: Date): Promise<void> {
  const { nextDue, ...data } = s.data;
  const after = { ...w.facts, ...(nextDue ? { nextDue } : {}), ...("netAmount" in data ? { net: data.netAmount as number | null } : {}), ...data } as WorkFacts;
  const due = isFinished(after) ? null : nextDue ?? dueAfter(after, addWorkdays(now, 1));
  await tx.work.updateMany({ where: { id: w.id, tenantId }, data: { ...data, nextDue: due } });
  await tx.workEvent.create({
    data: { tenantId, workId: w.id, event: s.event, note: s.note?.trim().slice(0, NOTE_MAX) || null, actorUserId: userId, at: now, before: { nextDue: w.facts.nextDue?.toISOString() ?? null, net: w.facts.net } },
  });
}

/** The visits of a job when it is over: one that took place is done, one still ahead is called off. */
export async function closeVisits(tx: Tx, tenantId: number, workId: number, now: Date, held = true): Promise<void> {
  const open = await tx.task.findMany({ where: { tenantId, workId, type: "meeting", status: { in: ["created", "in_progress"] } }, select: { id: true, startsAt: true } });
  const took = held ? open.filter((t) => t.startsAt && visitIsDue(t.startsAt, now)).map((t) => t.id) : [];
  const off = open.map((t) => t.id).filter((id) => !took.includes(id));
  if (took.length) await tx.task.updateMany({ where: { tenantId, id: { in: took } }, data: { status: "done", completedAt: now } });
  if (off.length) await tx.task.updateMany({ where: { tenantId, id: { in: off } }, data: { status: "cancelled" } });
}

type Plan = (tx: Tx, w: LockedWork, now: Date) => Promise<Step | null>;

async function takeStep(ctx: LeadCtx, id: number, plan: Plan): Promise<Result> {
  if (ctx.actor !== "user" || ctx.userId == null) return { error: "Only a person can do this" };
  const now = new Date();
  let step: Step | null = null;
  try {
    await db.$transaction(async (tx) => {
      await stampActor(tx, { userId: ctx.userId });
      const w = await lockWork(tx, ctx.tenantId, id, now);
      step = await plan(tx, w, now);
      if (step) await writeStep(tx, ctx.tenantId, ctx.userId, w, step, now);
    }, { timeout: 15_000 });
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
  if (step) audit("work", id, "update", null, { event: (step as Step).event }, { tenantId: ctx.tenantId, actor: ctx.actor });
  return { success: true };
}

const open = (w: LockedWork) => { if (isFinished(w.facts)) throw new Refused(OVER); };

/** Equipment handed over (rental): from now on the job waits for it to come back. */
export const startWork = (id: number, back: Date, ctx: LeadCtx) => takeStep(ctx, id, async (tx, w, now) => {
  if (w.facts.startedAt) return null;
  open(w);
  if (w.facts.doneAt) throw new Refused("This job is done already");
  if (budapestDay(back) < budapestDay(now)) throw new Refused("The day it comes back is in the past");
  await closeVisits(tx, ctx.tenantId, id, now);
  return { event: "started", data: { startedAt: now, nextDue: back } };
});

const finish: Plan = async (tx, w, now) => {
  if (w.facts.doneAt) return null;
  open(w);
  return { event: "done", data: { doneAt: now } };
};

/** Done without a signature. The end of a demo also moves its sale on: now we ask what they decided. */
export async function completeWork(id: number, ctx: LeadCtx): Promise<Result> {
  const own = { tenantId: ctx.tenantId };
  const plan: Plan = async (tx, w, now) => {
    const s = await finish(tx, w, now);
    if (s) await closeVisits(tx, ctx.tenantId, id, now);
    return s;
  };
  const row = await db.work.findFirst({ where: { id, ...own }, select: { kind: true, doneAt: true, leadId: true, lead: { select: { status: true, outcome: true, assignedToId: true } } } });
  if (!row) return { error: NOT_FOUND };
  if (row.kind !== "demo" || row.doneAt || row.lead.status !== "demo_booked" || row.lead.outcome !== "open") return takeStep(ctx, id, plan);
  return withLead(ctx, id, row.leadId, "demo_done", { event: "demo_delivered", ownerId: row.lead.assignedToId ?? ctx.userId }, plan);
}

/** A step of a demo and the move of its sale, together or not at all. */
async function withLead(ctx: LeadCtx, id: number, leadId: number, to: string, opts: Parameters<typeof changeLeadStatus>[3], plan: Plan): Promise<Result> {
  if (ctx.actor !== "user" || ctx.userId == null) return { error: "Only a person can do this" };
  const now = new Date();
  let event: string | undefined;
  const r = await changeLeadStatus(leadId, to, ctx, {
    ...opts,
    first: async (tx) => {
      const w = await lockWork(tx, ctx.tenantId, id, now);
      const s = await plan(tx, w, now);
      if (!s) throw new Refused("The job changed in the meantime, refresh the page");
      await writeStep(tx, ctx.tenantId, ctx.userId, w, s, now);
      event = s.event;
    },
  });
  if ("error" in r) return r;
  audit("work", id, "update", null, { event }, { tenantId: ctx.tenantId, actor: ctx.actor });
  return { success: true };
}

/** The invoice was issued in Számlázz.hu; here we keep its number and when the money is due. */
export const invoiceWork = (id: number, input: { number: string; due?: Date }, ctx: LeadCtx) => takeStep(ctx, id, async (tx, w, now) => {
  const number = input.number.trim().slice(0, 100);
  if (w.facts.invoicedAt) return null;
  open(w);
  if (isFree(w.facts)) throw new Refused("This job is free, it needs no invoice");
  if (!number) throw new Refused("Write the number of the invoice");
  return { event: "invoiced", note: number, data: { invoicedAt: now, invoiceNumber: number, paymentDue: input.due ?? new Date(now.getTime() + (await salesRules(ctx.tenantId, tx)).paymentDays * 86_400_000) } };
});

export const payWork = (id: number, ctx: LeadCtx) => takeStep(ctx, id, async (_tx, w, now) => {
  if (w.facts.paidAt) return null;
  open(w);
  if (!w.facts.invoicedAt) throw new Refused("Mark the invoice as sent first");
  return { event: "paid", data: { paidAt: now } };
});

/** The job will not happen. The sale stays accepted: that they said yes is still true. A demo sends its sale back to where it was. */
export async function cancelWork(id: number, reason: string, ctx: LeadCtx): Promise<Result> {
  const why = reason.trim().slice(0, 500);
  if (why.length < 3) return { error: "Say why it is cancelled" };
  const plan: Plan = async (tx, w, now) => {
    if (w.facts.cancelledAt) return null;
    if (w.facts.doneAt) throw new Refused("This job is done, so it cannot be cancelled");
    if (w.facts.invoicedAt || w.facts.paidAt) throw new Refused("The invoice is out. Take that back first");
    await closeVisits(tx, ctx.tenantId, id, now, false);
    return { event: "cancelled", note: why, data: { cancelledAt: now, cancelReason: why } };
  };
  const row = await db.work.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { kind: true, cancelledAt: true, leadId: true, lead: { select: { status: true, outcome: true, assignedToId: true } } } });
  if (!row) return { error: NOT_FOUND };
  if (row.kind !== "demo" || row.cancelledAt || row.lead.status !== "demo_booked" || row.lead.outcome !== "open") return takeStep(ctx, id, plan);
  const priceOut = await db.quote.findFirst({
    where: { tenantId: ctx.tenantId, leadId: row.leadId, status: { in: ["sent", "accepted"] }, template: { not: null }, NOT: { template: "demo" }, work: { is: null } }, select: { id: true },
  });
  const to = priceOut ? "offer_sent" : "qualified";
  return withLead(ctx, id, row.leadId, to, { transition: { from: "demo_booked", event: "demo_cancelled", to, action: null }, ownerId: row.lead.assignedToId ?? ctx.userId, note: why }, plan);
}

/** One wrong tap taken back, with the day and the price from before it. What it closed besides (a visit) stays closed. */
export const undoWork = (id: number, ctx: LeadCtx) => takeStep(ctx, id, async (tx, w) => {
  const last = lastStep(w.facts);
  if (!last) throw new Refused("There is nothing to take back");
  const back: Record<NonNullable<typeof last>, Patch> = {
    cancelled: { cancelledAt: null, cancelReason: null }, paid: { paidAt: null }, invoiced: { invoicedAt: null, invoiceNumber: null, paymentDue: null }, done: { doneAt: null }, started: { startedAt: null },
  };
  const words = { cancelled: "Cancelled", paid: "Paid", invoiced: "Invoice sent", done: "Done", started: "Equipment handed over" };
  const step = await tx.workEvent.findFirst({
    where: { tenantId: ctx.tenantId, workId: id, event: { in: last === "done" ? ["done", "signed"] : [last] } }, orderBy: { id: "desc" }, select: { before: true },
  });
  const was = step?.before as { nextDue: string | null; net: number | null } | null | undefined; // null: from before we kept it
  // Money taken back on a job still to be done: its day may have been changed since, and that one counts.
  const running = (last === "invoiced" || last === "paid") && !w.facts.doneAt;
  if (running) return { event: "undone", note: words[last], data: { ...back[last], ...(w.facts.nextDue ? { nextDue: w.facts.nextDue } : {}) } };
  return { event: "undone", note: words[last], data: { ...back[last], ...(was?.nextDue ? { nextDue: new Date(was.nextDue) } : {}), ...(was && last === "done" ? { netAmount: was.net } : {}) } };
});

export const setWorkDate = (id: number, due: Date, ctx: LeadCtx) => takeStep(ctx, id, async (_tx, w, now) => {
  open(w);
  if (budapestDay(due) < budapestDay(now)) throw new Refused("Choose today or a later day");
  return { event: "date", note: new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", dateStyle: "medium" }).format(due), data: { nextDue: due, ...(w.facts.doneAt && w.facts.invoicedAt ? { paymentDue: due } : {}) } };
});

export async function assignWork(id: number, userId: number, ctx: LeadCtx): Promise<Result> {
  const user = await db.user.findFirst({ where: { id: userId, ...worksInTenant(ctx.tenantId) }, select: { name: true } });
  if (!user) return { error: "User not found" };
  return takeStep(ctx, id, async (tx, w) => {
    await tx.task.updateMany({ where: { tenantId: ctx.tenantId, workId: id, status: { in: ["created", "in_progress"] } }, data: { assignedToId: userId } });
    return { event: "owner", note: user.name, data: { assignedToId: userId, ...(w.facts.nextDue ? { nextDue: w.facts.nextDue } : {}) } }; // the day stays
  });
}

/** A note changes nothing else, on a finished job neither. */
export async function noteWork(id: number, note: string, ctx: LeadCtx): Promise<Result> {
  const text = note.trim().slice(0, NOTE_MAX);
  if (!text) return { error: "The note is empty" };
  if (ctx.userId == null) return { error: "Only a person can do this" };
  if (!(await db.work.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { id: true } }))) return { error: NOT_FOUND };
  await db.workEvent.create({ data: { tenantId: ctx.tenantId, workId: id, event: "note", note: text, actorUserId: ctx.userId } });
  return { success: true };
}
