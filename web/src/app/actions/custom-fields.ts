"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

/** A stable key from the label, once per pipeline (the table enforces it): "Mérés helye" is meres_helye, the next one meres_helye_2. */
function newKey(label: string, taken: string[]): string {
  const base = label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 40) || "field";
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}_${n}`;
  return key;
}

export async function upsertCustomField(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const pipelineId = parseInt(formData.get("pipelineId") as string);
  const fieldId    = formData.get("fieldId") as string | null;
  const label      = (formData.get("label") as string)?.trim();
  const type       = (formData.get("type") as string) ?? "text";
  const required   = formData.get("required") === "true";
  const position   = parseInt(formData.get("position") as string) || 0;
  const optionsRaw = (formData.get("options") as string)?.trim();

  if (!label) return { error: "Field name is required" };

  const options: string[] | null = optionsRaw
    ? optionsRaw.split("\n").map((s) => s.trim()).filter(Boolean)
    : null;
  // The ticked options are saved joined with commas: one that has a comma would come back as two.
  const comma = type === "multi_select" ? options?.find((o) => o.includes(",")) : undefined;
  if (comma) return { error: `An option in a multi-select field cannot contain a comma: ${comma}` };

  if (fieldId) {
    const id = parseInt(fieldId);
    const before = await db.pipelineCustomField.findFirst({
      where: { id, pipeline: { tenantId } },
      select: { label: true, type: true, required: true, position: true },
    });
    if (!before) return { error: "Field not found" };
    await db.pipelineCustomField.update({
      where: { id },
      data: {
        label, type, required, position,
        options: options ? (options as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
    audit("custom_field", id, "update", before, { label, type, required, position });
  } else {
    const pipeline = await db.pipeline.findFirst({
      where: { id: pipelineId, tenantId },
      select: { id: true, customFields: { select: { key: true } } },
    });
    if (!pipeline) return { error: "Pipeline not found" };
    const key = newKey(label, pipeline.customFields.map((f) => f.key));
    const field = await db.pipelineCustomField.create({
      data: {
        pipelineId, key, label, type, required, position,
        options: options ? (options as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
    audit("custom_field", field.id, "create", null, { pipelineId, key, label, type, required });
  }

  revalidatePath("/deals/setup");
  revalidatePath("/deals");
  return { success: true };
}

export async function deleteCustomField(fieldId: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) throw new Error(denied);
  const before = await db.pipelineCustomField.findFirst({
    where: { id: fieldId, pipeline: { tenantId } },
    select: { pipelineId: true, key: true, label: true, type: true },
  });
  if (!before) return;

  await db.pipelineCustomField.delete({ where: { id: fieldId } });

  audit("custom_field", fieldId, "delete", before, null);
  revalidatePath("/deals/setup");
  revalidatePath("/deals");
}
