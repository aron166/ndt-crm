"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit, diff } from "@/lib/audit";
import { clearedCustomFields, customFieldsFromForm, moveDealToStage } from "@/lib/deals/service";
import { deleteCompany } from "@/app/actions/companies";
import { deletePerson } from "@/app/actions/persons";
import { requireCrmUser, requirePermission } from "@/lib/actor";
import { foreignIdError } from "@/lib/foreign-ids";
import { DEFAULT_DATA_COLOR } from "@/lib/data-colors";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

export async function createDeal(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const title      = (formData.get("title") as string)?.trim();
  const companyIdStr = formData.get("companyId") as string;
  const pipelineIdStr = formData.get("pipelineId") as string;
  const stageIdStr   = formData.get("stageId") as string;
  const valueStr     = formData.get("value") as string | null;
  const personIdStr  = formData.get("personId") as string | null;
  const closeDate    = formData.get("expectedCloseDate") as string | null;

  if (!title) return { error: "Title is required" };
  if (!companyIdStr) return { error: "Company is required" };

  // collect custom field values (prefixed cf_)
  const customFields = customFieldsFromForm(formData);

  const refErr = await foreignIdError(tenantId, {
    companyId: parseInt(companyIdStr),
    personId: personIdStr ? parseInt(personIdStr) : null,
    pipelineId: pipelineIdStr ? parseInt(pipelineIdStr) : null,
    stageId: stageIdStr ? parseInt(stageIdStr) : null,
  });
  if (refErr) return { error: refErr };

  // position = max existing + 1
  const maxPos = await db.deal.aggregate({
    where: { tenantId, stageId: stageIdStr ? parseInt(stageIdStr) : null },
    _max: { position: true },
  });

  const deal = await db.deal.create({
    data: {
      tenantId,
      title,
      companyId: parseInt(companyIdStr),
      pipelineId: pipelineIdStr ? parseInt(pipelineIdStr) : null,
      stageId: stageIdStr ? parseInt(stageIdStr) : null,
      personId: personIdStr ? parseInt(personIdStr) : null,
      value: valueStr ? parseFloat(valueStr) : null,
      currency: "HUF",
      expectedCloseDate: closeDate ? new Date(closeDate) : null,
      position: (maxPos._max.position ?? -1) + 1,
      stageEnteredAt: new Date(),
      ...(Object.keys(customFields).length > 0 ? { customFields } : {}),
    },
  });

  audit("deal", deal.id, "create", null, { title, stageId: deal.stageId });
  revalidatePath("/deals");
  return { success: true, dealId: deal.id };
}

/** Writes only the fields the form sent: an absent one stays as it is, an empty one is emptied. */
export async function updateDeal(id: number, formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const title = formData.has("title") ? String(formData.get("title")).trim() : undefined;
  if (title === "") return { error: "Title is required" };

  const valueStr  = formData.get("value") as string | null;
  const closeDate = formData.get("expectedCloseDate") as string | null;
  const companyIdStr = formData.get("companyId") as string | null;
  if (companyIdStr === "") return { error: "Company is required" };
  const personIdStr = formData.get("personId") as string | null;
  const stageIdStr  = formData.get("stageId") as string | null;

  const customFields = customFieldsFromForm(formData);
  const cleared = clearedCustomFields(formData);

  const refErr = await foreignIdError(tenantId, {
    companyId: companyIdStr ? parseInt(companyIdStr) : null,
    personId: personIdStr ? parseInt(personIdStr) : null,
    stageId: stageIdStr ? parseInt(stageIdStr) : null,
  });
  if (refErr) return { error: refErr };

  const before = await db.deal.findFirst({
    where: { id, tenantId },
    select: { title: true, stageId: true, companyId: true, personId: true, value: true, expectedCloseDate: true, customFields: true },
  });

  // Every check moveDealToStage makes (deal, tenant stage) is done before the first write,
  // so a modal save is never left half-applied by a refused stage.
  if (!before) return { error: "Job not found" };
  const stageId = stageIdStr ? parseInt(stageIdStr) : null;
  const stageMove = stageId != null && stageId !== before.stageId;

  const nextFields = { ...(before.customFields as Record<string, string> | null), ...customFields };
  for (const key of cleared) delete nextFields[key];

  const data = {
    ...(title !== undefined ? { title } : {}),
    ...(valueStr !== null ? { value: valueStr ? parseFloat(valueStr) : null } : {}),
    ...(closeDate !== null ? { expectedCloseDate: closeDate ? new Date(closeDate) : null } : {}),
    ...(companyIdStr !== null ? { companyId: parseInt(companyIdStr) } : {}),
    ...(personIdStr !== null ? { personId: personIdStr ? parseInt(personIdStr) : null } : {}),
    // A real stage change goes through the board's path below; an empty stage = cleared, as before.
    ...(stageMove || stageIdStr === null ? {} : { stageId }),
    ...(Object.keys(customFields).length + cleared.length > 0 ? { customFields: nextFields } : {}),
  };
  await db.deal.updateMany({ where: { id, tenantId }, data: { ...data, updatedAt: new Date() } });

  const was = { ...before, value: before.value != null ? Number(before.value) : null };
  const d = diff(Object.fromEntries(Object.keys(data).map((key) => [key, was[key as keyof typeof was]])), data);
  if (Object.keys(d.after).length > 0) audit("deal", id, "update", d.before, d.after);
  // "Fázis" in the modal = a drag on the board: stage clock, audit with the stages, deal_stage_changed.
  if (stageMove && stageId != null) {
    const moved = await moveDealToStage(tenantId, id, stageId);
    if ("error" in moved) return { error: en(moved.error) };
  }
  revalidatePath("/deals");
  return { success: true };
}

export async function moveDeal(
  dealId: number,
  newStageId: number,
  newPosition: number
) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  // Shared with PATCH /api/deals/:id (lib/deals/service.ts): idle clock, audit, deal_stage_changed.
  const res = await moveDealToStage(tenantId, dealId, newStageId, { position: newPosition });
  // A deal deleted in another tab stays a silent no-op, as before the shared path; a bad stage throws, as before.
  if ("error" in res && res.error !== "Deal nem található") throw new Error(res.error);
  revalidatePath("/deals");
}

export async function deleteDeal(
  id: number,
  // Optional cascade: also soft-delete the linked company / person. Both are
  // recoverable (deletedAt + restore), so this stays non-destructive.
  cascade?: { company?: boolean; person?: boolean },
) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "records.delete");
  if (denied) throw new Error(denied);
  const before = await db.deal.findFirst({
    where: { id, tenantId },
    select: { title: true, stageId: true, value: true, companyId: true, personId: true },
  });

  await db.deal.deleteMany({ where: { id, tenantId } });

  if (before) audit("deal", id, "delete", before, null);

  if (cascade?.company && before?.companyId) await deleteCompany(before.companyId);
  if (cascade?.person && before?.personId) await deletePerson(before.personId);

  revalidatePath("/deals");
}

// ── Pipeline management ────────────────────────────────────────

export async function createPipeline(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { error: "Name is required" };

  const pipeline = await db.pipeline.create({
    data: { tenantId, name, position: 0 },
  });
  revalidatePath("/deals");
  return { success: true, pipelineId: pipeline.id };
}

export async function upsertStage(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const pipelineId  = parseInt(formData.get("pipelineId") as string);
  const stageIdStr  = formData.get("stageId") as string | null;
  const name        = (formData.get("name") as string)?.trim();
  const color       = (formData.get("color") as string) || DEFAULT_DATA_COLOR;
  const typedChance = parseInt(formData.get("probability") as string);
  const probability = Number.isNaN(typedChance) ? 50 : typedChance; // 0 is a real answer: a lost stage
  const position    = parseInt(formData.get("position") as string) || 0;
  const isTerminalWon  = formData.get("isTerminalWon") === "true";
  const isTerminalLost = formData.get("isTerminalLost") === "true";

  if (!name) return { error: "Name is required" };

  if (stageIdStr) {
    await db.pipelineStage.updateMany({
      where: { id: parseInt(stageIdStr), pipeline: { tenantId } },
      data: { name, color, probability, position, isTerminalWon, isTerminalLost },
    });
  } else {
    const pipeline = await db.pipeline.findFirst({
      where: { id: pipelineId, tenantId },
      select: { id: true },
    });
    if (!pipeline) return { error: "Pipeline not found" };
    await db.pipelineStage.create({
      data: { pipelineId, name, color, probability, position, isTerminalWon, isTerminalLost },
    });
  }

  revalidatePath("/deals/setup");
  return { success: true };
}

export async function reorderStages(pipelineId: number, orderedIds: number[]) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  // Verify the pipeline belongs to this tenant before touching its stages —
  // app-level scoping is the only multi-tenant guard (ADR/002).
  const pipeline = await db.pipeline.findFirst({
    where: { id: pipelineId, tenantId },
    select: { id: true },
  });
  if (!pipeline) return { error: "Pipeline not found" };

  // Persist the new column order. Scope each update to the pipeline so a stray
  // id from another pipeline can't be repositioned.
  await db.$transaction(
    orderedIds.map((id, index) =>
      db.pipelineStage.updateMany({
        where: { id, pipelineId },
        data: { position: index },
      }),
    ),
  );
  revalidatePath("/deals/setup");
  revalidatePath("/deals");
  return { success: true };
}

export async function deleteStage(stageId: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) throw new Error(denied);
  const stage = await db.pipelineStage.findFirst({
    where: { id: stageId, pipeline: { tenantId } },
    select: { id: true },
  });
  if (!stage) return;

  // Move deals in this stage to null stage first
  await db.deal.updateMany({
    where: { stageId, tenantId },
    data: { stageId: null },
  });
  await db.pipelineStage.delete({ where: { id: stageId } });
  revalidatePath("/deals/setup");
  revalidatePath("/deals");
}
