"use server";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit, diff } from "@/lib/audit";
import { computeCostAmount, numFromDecimal } from "@/lib/tasks/costing";
import { getActor, requireCrmUser } from "@/lib/actor";
import { asActor } from "@/lib/leads/actor-stamp";
import { atBudapest, budapestParts } from "@/lib/leads/lifecycle";
import { foreignIdError } from "@/lib/foreign-ids";
import { budapestDay, isDayOnly } from "@/lib/day";
import { syncCallbackEvent, removeCallbackEvent } from "@/lib/integrations/google-calendar";
import { currentTenantId } from "@/lib/access/current";

/**
 * Parse the optional cost-line fields off a task form. Cost code carries a
 * measurable amount (quantity × unit rate → HUF) — decisions.md #15. Returns
 * nulls when a field is blank so an empty cost section clears the line.
 */
function parseCostFields(formData: FormData) {
  const num = (key: string): number | null => {
    const raw = (formData.get(key) as string | null)?.trim();
    if (!raw) return null;
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  };
  const costCode = ((formData.get("costCode") as string) || "").trim() || null;
  const costQuantity = num("costQuantity");
  const costUnit = ((formData.get("costUnit") as string) || "").trim() || null;
  const costUnitRate = num("costUnitRate");
  const costAmount = computeCostAmount(costQuantity, costUnitRate);
  return { costCode, costQuantity, costUnit, costUnitRate, costAmount };
}

/** The form knows only the day. The agreed hour stays: the same day changes nothing, another day keeps the hour. */
function dueFromForm(day: string | null, before: Date | null | undefined): Date | null {
  if (!day) return null;
  const typed = new Date(day);
  if (!before || isDayOnly(before)) return typed;
  if (budapestDay(before) === budapestDay(typed)) return before; // what the form showed
  const { h, min } = budapestParts(before);
  return atBudapest(typed.getUTCFullYear(), typed.getUTCMonth() + 1, typed.getUTCDate(), h, min);
}

/**
 * The lead waited for this very call or visit, so its date moves with it (a parked one is read by its recall date). Moved past
 * another open task of the lead, that one is the next step now: it must not wait behind the moved one.
 */
async function moveLeadWithTask(tx: Prisma.TransactionClient, leadId: number, taskId: number, was: Date, due: Date): Promise<void> {
  const tenantId = await currentTenantId();
  const sooner = await tx.task.findFirst({
    where: { tenantId, leadId, id: { not: taskId }, status: { in: ["created", "in_progress"] }, dueDate: { gte: was, lt: due } },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }], select: { title: true, dueDate: true },
  });
  const next = sooner?.dueDate ?? due;
  const step = sooner ? { nextAction: sooner.title.split(": ")[0] } : {}; // our own tasks are titled "step: who"
  const lead = { id: leadId, tenantId, outcome: "open" };
  await tx.lead.updateMany({ where: { ...lead, status: "recall", recallDate: was }, data: { recallDate: next, recallReason: "timing" } }); // as setNextCall: a day somebody picked
  await tx.lead.updateMany({ where: { ...lead, nextDue: was }, data: { nextDue: next, ...step } });
}

export async function createTask(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const title = formData.get("title") as string;
  if (!title?.trim()) return { error: "Title is required" };

  const dueDateStr   = formData.get("dueDate") as string | null;
  const estStr       = formData.get("estimatedMinutes") as string | null;
  const companyIdStr = formData.get("companyId") as string | null;
  const personIdStr  = formData.get("personId") as string | null;
  const parentIdStr  = formData.get("parentTaskId") as string | null;

  const companyId = companyIdStr ? parseInt(companyIdStr, 10) : null;
  const personId = personIdStr ? parseInt(personIdStr, 10) : null;
  const parentTaskId = parentIdStr ? parseInt(parentIdStr, 10) : null;
  const parent = parentTaskId == null ? null
    : await db.task.findFirst({ where: { id: parentTaskId, tenantId }, select: { companyId: true, personId: true } });
  // A subtask takes its parent's company and person as they are, deleted since or not: the window locks them.
  const refErr = await foreignIdError(tenantId, {
    companyId: companyId === parent?.companyId ? null : companyId, personId: personId === parent?.personId ? null : personId,
  });
  if (refErr) return { error: refErr };

  const cost = parseCostFields(formData);

  const task = await db.task.create({
    data: {
      tenantId,
      title: title.trim(),
      type: (formData.get("type") as string) || "internal",
      category: (formData.get("category") as string) || null,
      status: "created",
      description: (formData.get("description") as string) || null,
      dueDate: dueDateStr ? new Date(dueDateStr) : null,
      estimatedMinutes: estStr ? parseInt(estStr, 10) : null,
      companyId,
      personId,
      parentTaskId,
      ...cost,
    },
  });

  await audit("task", task.id, "create", null, {
    title: task.title, status: task.status, type: task.type,
    costCode: cost.costCode, costAmount: cost.costAmount,
  });

  revalidatePath("/tasks");
  if (task.companyId) revalidatePath(`/companies/${task.companyId}`);
  if (task.personId)  revalidatePath(`/persons/${task.personId}`);
  return { success: true };
}

/** Writes only the fields the form sent: an absent one stays as it is, an empty one is emptied. */
export async function updateTask(id: number, formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const text = (key: string) => (formData.has(key) ? String(formData.get(key)).trim() || null : undefined);
  const int = (key: string) => { const v = text(key); return v == null ? v : parseInt(v, 10); };
  const title = text("title");
  if (title === null) return { error: "Title is required" };

  const before = await db.task.findFirst({
    where: { id, tenantId },
    select: { title: true, status: true, type: true, category: true, dueDate: true, startsAt: true, leadId: true,
              estimatedMinutes: true, actualMinutes: true, description: true, companyId: true, personId: true,
              costCode: true, costQuantity: true, costUnit: true, costUnitRate: true, costAmount: true },
  });
  if (!before) return { error: "Task not found" };
  const companyId = int("companyId"), personId = int("personId");
  const refErr = await foreignIdError(tenantId, { companyId, personId });
  if (refErr) return { error: refErr };

  const dueDate = formData.has("dueDate") ? dueFromForm(formData.get("dueDate") as string, before.dueDate) : before.dueDate;
  const moved = before.dueDate != null && dueDate != null && dueDate.getTime() !== before.dueDate.getTime();
  const newStatus = text("status") ?? before.status;
  const cost = parseCostFields(formData);
  const costQuantity = formData.has("costQuantity") ? cost.costQuantity : numFromDecimal(before.costQuantity);
  const costUnitRate = formData.has("costUnitRate") ? cost.costUnitRate : numFromDecimal(before.costUnitRate);

  // undefined = not sent: the database keeps it.
  const data = {
    title,
    type: text("type") ?? undefined,
    category: text("category"),
    status: newStatus === before.status ? undefined : newStatus,
    description: text("description"),
    dueDate: formData.has("dueDate") ? dueDate : undefined,
    // A visit is where its start says: the two never part.
    startsAt: moved && before.startsAt?.getTime() === before.dueDate!.getTime() ? dueDate : undefined,
    companyId,
    personId,
    estimatedMinutes: int("estimatedMinutes"),
    actualMinutes: int("actualMinutes"),
    costCode: formData.has("costCode") ? cost.costCode : undefined,
    costUnit: formData.has("costUnit") ? cost.costUnit : undefined,
    ...(formData.has("costQuantity") || formData.has("costUnitRate")
      ? { costQuantity, costUnitRate, costAmount: computeCostAmount(costQuantity, costUnitRate) } : {}),
  };
  const leadId = moved && !["done", "cancelled"].includes(newStatus) && (before.type === "call" || before.type === "meeting") ? before.leadId : null;
  const { userId } = await getActor(tenantId);
  // Both or neither: saved without its lead, a second try would see the new date already there and leave the lead behind for good.
  await asActor({ userId }, async (tx) => {
    // The lead's row first, as everywhere: two saves at once must not wait for each other.
    if (leadId != null) await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${tenantId} FOR UPDATE`;
    await tx.task.updateMany({ where: { id, tenantId }, data: { ...data, updatedAt: new Date() } });
    if (leadId != null) await moveLeadWithTask(tx, leadId, id, before.dueDate!, dueDate!);
  });
  if (leadId != null) {
    revalidatePath("/leads");
    revalidatePath(`/leads/${leadId}`);
  }
  // A callback's Google event follows its date and status; a failure only reports, never blocks.
  await syncCallbackEvent(tenantId, id);

  const sent = Object.entries(data).filter(([, v]) => v !== undefined);
  const was = Object.fromEntries(sent.map(([k]) => {
    const v = before[k as keyof typeof before];
    return [k, k.startsWith("cost") && k !== "costCode" && k !== "costUnit" ? numFromDecimal(v) : v];
  }));
  const d = diff(was, Object.fromEntries(sent));
  if (Object.keys(d.after).length > 0) await audit("task", id, "update", d.before, d.after);

  revalidatePath("/tasks");
  revalidatePath(`/tasks/${id}`);
  for (const c of new Set([before.companyId, companyId])) if (c) revalidatePath(`/companies/${c}`);
  for (const p of new Set([before.personId, personId])) if (p) revalidatePath(`/persons/${p}`);
  return { success: true };
}

export async function completeTask(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const before = await db.task.findFirst({
    where: { id, tenantId },
    select: { status: true, companyId: true, personId: true },
  });
  await db.task.updateMany({
    where: { id, tenantId },
    data: { status: "done", completedAt: new Date(), updatedAt: new Date() },
  });
  await syncCallbackEvent(tenantId, id);
  await audit("task", id, "update", { status: before?.status }, { status: "done" });
  revalidatePath("/tasks");
  if (before?.companyId) revalidatePath(`/companies/${before.companyId}`);
  if (before?.personId)  revalidatePath(`/persons/${before.personId}`);
}

export async function reopenTask(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const before = await db.task.findFirst({
    where: { id, tenantId },
    select: { status: true, companyId: true, personId: true },
  });
  await db.task.updateMany({
    where: { id, tenantId },
    data: { status: "created", completedAt: null, updatedAt: new Date() },
  });
  await syncCallbackEvent(tenantId, id);
  await audit("task", id, "update", { status: before?.status }, { status: "created" });
  revalidatePath("/tasks");
  if (before?.companyId) revalidatePath(`/companies/${before.companyId}`);
  if (before?.personId)  revalidatePath(`/persons/${before.personId}`);
}

export async function moveTask(id: number, newStatus: string) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const task = await db.task.findFirst({
    where: { id, tenantId },
    select: { status: true, companyId: true, personId: true },
  });
  if (!task) return;

  await db.task.updateMany({
    where: { id, tenantId },
    data: {
      status: newStatus,
      completedAt: newStatus === "done" ? new Date() : null,
      updatedAt: new Date(),
    },
  });
  await syncCallbackEvent(tenantId, id);
  await audit("task", id, "update", { status: task.status }, { status: newStatus });
  revalidatePath("/tasks");
  if (task.companyId) revalidatePath(`/companies/${task.companyId}`);
  if (task.personId)  revalidatePath(`/persons/${task.personId}`);
}

export async function deleteTask(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const task = await db.task.findFirst({
    where: { id, tenantId },
    select: { title: true, status: true, setMembership: true },
  });
  if (task) await removeCallbackEvent(tenantId, task.setMembership);
  await db.task.deleteMany({ where: { id, tenantId } });
  await audit("task", id, "delete", { title: task?.title, status: task?.status }, null);
  revalidatePath("/tasks");
}
