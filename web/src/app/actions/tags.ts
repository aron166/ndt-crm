"use server";

import { db } from "@/lib/db";
import { requireCrmUser } from "@/lib/actor";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { DEFAULT_DATA_COLOR } from "@/lib/data-colors";
import { currentTenantId } from "@/lib/access/current";

export type TaggableType = "company" | "person" | "deal" | "task" | "interaction";

function revalidateEntity(type: TaggableType, id: number) {
  if (type === "company")  revalidatePath(`/companies/${id}`);
  if (type === "person")   revalidatePath(`/persons/${id}`);
  if (type === "task")     revalidatePath(`/tasks/${id}`);
}

// Taggings carry no tenantId: the tag is tenant-scoped (tenantId_name), and the
// tagged entity is verified here before anything is linked or unlinked.
async function entityInTenant(type: TaggableType, id: number): Promise<boolean> {
  const tenantId = await currentTenantId();
  const where = { id, tenantId };
  const select = { id: true };
  switch (type) {
    case "company": return !!(await db.company.findFirst({ where, select }));
    case "person": return !!(await db.person.findFirst({ where, select }));
    case "deal": return !!(await db.deal.findFirst({ where, select }));
    case "task": return !!(await db.task.findFirst({ where, select }));
    case "interaction": return !!(await db.interaction.findFirst({ where, select }));
    default: return false;
  }
}

export async function addTag(
  taggableType: TaggableType,
  taggableId: number,
  name: string,
  color?: string
) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const trimmed = name.trim();
  if (!trimmed) return { error: "Empty tag" };
  if (!(await entityInTenant(taggableType, taggableId))) return { error: "Not found" };

  const tag = await db.tag.upsert({
    where: { tenantId_name: { tenantId, name: trimmed } },
    update: {},
    create: { tenantId, name: trimmed, color: color ?? DEFAULT_DATA_COLOR },
  });

  const tagging = await db.tagging.upsert({
    where: { tagId_taggableType_taggableId: { tagId: tag.id, taggableType, taggableId } },
    update: {},
    create: { tagId: tag.id, taggableType, taggableId },
  });

  audit("tagging", tagging.id, "create", null, {
    tagId: tag.id, tagName: trimmed, taggableType, taggableId,
  });

  revalidateEntity(taggableType, taggableId);
  return { success: true, tag };
}

export async function removeTag(
  taggableType: TaggableType,
  taggableId: number,
  tagId: number
) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const tag = await db.tag.findFirst({ where: { id: tagId, tenantId }, select: { id: true } });
  if (!tag || !(await entityInTenant(taggableType, taggableId))) return { error: "Not found" };

  const existing = await db.tagging.findUnique({
    where: { tagId_taggableType_taggableId: { tagId, taggableType, taggableId } },
    select: { id: true },
  });

  await db.tagging.deleteMany({
    where: { tagId, taggableType, taggableId },
  });

  if (existing) {
    audit("tagging", existing.id, "delete", { tagId, taggableType, taggableId }, null);
  }
  revalidateEntity(taggableType, taggableId);
  return { success: true };
}

export async function getTagsForEntity(type: TaggableType, id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  if (!(await entityInTenant(type, id))) return [];
  const taggings = await db.tagging.findMany({
    where: { taggableType: type, taggableId: id, tag: { tenantId } },
    include: { tag: true },
    orderBy: { createdAt: "asc" },
  });
  return taggings.map((t) => t.tag);
}
