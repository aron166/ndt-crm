"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { clearedCustomFields, customFieldsFromForm, moveDealToStage } from "@/lib/deals/service";
import { deleteCompany } from "@/app/actions/companies";
import { deletePerson } from "@/app/actions/persons";
import { requireCrmUser } from "@/lib/actor";
import { DEFAULT_DATA_COLOR } from "@/lib/data-colors";

const TENANT_ID = 1;

// Foreign ids taken from input must belong to this tenant before they are
// written onto a deal. Returns an error message or null.
async function foreignIdError(ids: {
  companyId?: number | null; personId?: number | null; pipelineId?: number | null; stageId?: number | null;
}): Promise<string | null> {
  const { companyId, personId, pipelineId, stageId } = ids;
  if (companyId != null && !(await db.company.findFirst({ where: { id: companyId, tenantId: TENANT_ID }, select: { id: true } }))) return "Cég nem található";
  if (personId != null && !(await db.person.findFirst({ where: { id: personId, tenantId: TENANT_ID }, select: { id: true } }))) return "Személy nem található";
  if (pipelineId != null && !(await db.pipeline.findFirst({ where: { id: pipelineId, tenantId: TENANT_ID }, select: { id: true } }))) return "Pipeline nem található";
  if (stageId != null && !(await db.pipelineStage.findFirst({ where: { id: stageId, pipeline: { tenantId: TENANT_ID } }, select: { id: true } }))) return "Szakasz nem található";
  return null;
}

export async function createDeal(formData: FormData) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const title      = (formData.get("title") as string)?.trim();
  const companyIdStr = formData.get("companyId") as string;
  const pipelineIdStr = formData.get("pipelineId") as string;
  const stageIdStr   = formData.get("stageId") as string;
  const valueStr     = formData.get("value") as string | null;
  const personIdStr  = formData.get("personId") as string | null;
  const closeDate    = formData.get("expectedCloseDate") as string | null;

  if (!title) return { error: "Cím kötelező" };
  if (!companyIdStr) return { error: "Cég kötelező" };

  // collect custom field values (prefixed cf_)
  const customFields = customFieldsFromForm(formData);

  const refErr = await foreignIdError({
    companyId: parseInt(companyIdStr),
    personId: personIdStr ? parseInt(personIdStr) : null,
    pipelineId: pipelineIdStr ? parseInt(pipelineIdStr) : null,
    stageId: stageIdStr ? parseInt(stageIdStr) : null,
  });
  if (refErr) return { error: refErr };

  // position = max existing + 1
  const maxPos = await db.deal.aggregate({
    where: { tenantId: TENANT_ID, stageId: stageIdStr ? parseInt(stageIdStr) : null },
    _max: { position: true },
  });

  const deal = await db.deal.create({
    data: {
      tenantId: TENANT_ID,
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
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const title = formData.has("title") ? String(formData.get("title")).trim() : undefined;
  if (title === "") return { error: "Cím kötelező" };

  const valueStr  = formData.get("value") as string | null;
  const closeDate = formData.get("expectedCloseDate") as string | null;
  const companyIdStr = formData.get("companyId") as string | null;
  if (companyIdStr === "") return { error: "Cég kötelező" };
  const personIdStr = formData.get("personId") as string | null;
  const stageIdStr  = formData.get("stageId") as string | null;

  const customFields = customFieldsFromForm(formData);
  const cleared = clearedCustomFields(formData);

  const refErr = await foreignIdError({
    companyId: companyIdStr ? parseInt(companyIdStr) : null,
    personId: personIdStr ? parseInt(personIdStr) : null,
    stageId: stageIdStr ? parseInt(stageIdStr) : null,
  });
  if (refErr) return { error: refErr };

  const before = await db.deal.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { title: true, stageId: true, companyId: true, value: true, customFields: true },
  });

  // Every check moveDealToStage makes (deal, tenant stage) is done before the first write,
  // so a modal save is never left half-applied by a refused stage.
  if (!before) return { error: "Deal nem található" };
  const stageId = stageIdStr ? parseInt(stageIdStr) : null;
  const stageMove = stageId != null && stageId !== before.stageId;

  const nextFields = { ...(before.customFields as Record<string, string> | null), ...customFields };
  for (const key of cleared) delete nextFields[key];

  await db.deal.updateMany({
    where: { id, tenantId: TENANT_ID },
    data: {
      ...(title !== undefined ? { title } : {}),
      ...(valueStr !== null ? { value: valueStr ? parseFloat(valueStr) : null } : {}),
      ...(closeDate !== null ? { expectedCloseDate: closeDate ? new Date(closeDate) : null } : {}),
      ...(companyIdStr !== null ? { companyId: parseInt(companyIdStr) } : {}),
      ...(personIdStr !== null ? { personId: personIdStr ? parseInt(personIdStr) : null } : {}),
      // A real stage change goes through the board's path below; an empty stage = cleared, as before.
      ...(stageMove || stageIdStr === null ? {} : { stageId }),
      ...(Object.keys(customFields).length + cleared.length > 0 ? { customFields: nextFields } : {}),
      updatedAt: new Date(),
    },
  });

  const movedCompany = companyIdStr !== null && parseInt(companyIdStr) !== before.companyId;
  audit("deal", id, "update",
    { title: before.title, ...(movedCompany ? { companyId: before.companyId } : {}) },
    { title: title ?? before.title, ...(movedCompany ? { companyId: parseInt(companyIdStr) } : {}) });
  // "Fázis" in the modal = a drag on the board: stage clock, audit with the stages, deal_stage_changed.
  if (stageMove && stageId != null) {
    const moved = await moveDealToStage(TENANT_ID, id, stageId);
    if ("error" in moved) return { error: moved.error };
  }
  revalidatePath("/deals");
  return { success: true };
}

export async function moveDeal(
  dealId: number,
  newStageId: number,
  newPosition: number
) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) throw new Error(denied);
  // Shared with PATCH /api/deals/:id (lib/deals/service.ts): idle clock, audit, deal_stage_changed.
  const res = await moveDealToStage(TENANT_ID, dealId, newStageId, { position: newPosition });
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
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) throw new Error(denied);
  const before = await db.deal.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { title: true, stageId: true, value: true, companyId: true, personId: true },
  });

  await db.deal.deleteMany({ where: { id, tenantId: TENANT_ID } });

  if (before) audit("deal", id, "delete", before, null);

  if (cascade?.company && before?.companyId) await deleteCompany(before.companyId);
  if (cascade?.person && before?.personId) await deletePerson(before.personId);

  revalidatePath("/deals");
}

// ── Pipeline management ────────────────────────────────────────

export async function createPipeline(formData: FormData) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { error: "Név kötelező" };

  const pipeline = await db.pipeline.create({
    data: { tenantId: TENANT_ID, name, position: 0 },
  });
  revalidatePath("/deals");
  return { success: true, pipelineId: pipeline.id };
}

export async function upsertStage(formData: FormData) {
  const denied = await requireCrmUser(TENANT_ID);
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

  if (!name) return { error: "Név kötelező" };

  if (stageIdStr) {
    await db.pipelineStage.updateMany({
      where: { id: parseInt(stageIdStr), pipeline: { tenantId: TENANT_ID } },
      data: { name, color, probability, position, isTerminalWon, isTerminalLost },
    });
  } else {
    const pipeline = await db.pipeline.findFirst({
      where: { id: pipelineId, tenantId: TENANT_ID },
      select: { id: true },
    });
    if (!pipeline) return { error: "Pipeline nem található" };
    await db.pipelineStage.create({
      data: { pipelineId, name, color, probability, position, isTerminalWon, isTerminalLost },
    });
  }

  revalidatePath("/deals/setup");
  return { success: true };
}

export async function reorderStages(pipelineId: number, orderedIds: number[]) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  // Verify the pipeline belongs to this tenant before touching its stages —
  // app-level scoping is the only multi-tenant guard (ADR/002).
  const pipeline = await db.pipeline.findFirst({
    where: { id: pipelineId, tenantId: TENANT_ID },
    select: { id: true },
  });
  if (!pipeline) return { error: "Pipeline nem található" };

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
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) throw new Error(denied);
  const stage = await db.pipelineStage.findFirst({
    where: { id: stageId, pipeline: { tenantId: TENANT_ID } },
    select: { id: true },
  });
  if (!stage) return;

  // Move deals in this stage to null stage first
  await db.deal.updateMany({
    where: { stageId, tenantId: TENANT_ID },
    data: { stageId: null },
  });
  await db.pipelineStage.delete({ where: { id: stageId } });
  revalidatePath("/deals/setup");
  revalidatePath("/deals");
}
