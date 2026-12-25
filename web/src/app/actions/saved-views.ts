"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

// A saved COMPANY view is now also a campaign's outreach target list
// (campaigns.audience_view_id), so these actions decide who gets cold-emailed.
// They had no auth check and deleteSavedView had no tenant scope either: it
// deleted by bare id. A server action is callable by id regardless of the
// (app) layout's login redirect, so that was a delete-anything primitive.

async function requireUser(): Promise<{ error: string } | null> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  return userId == null ? { error: NOT_A_CRM_USER } : null;
}

export type ViewEntityType = "company" | "person" | "deal" | "task" | "lead";

export async function getSavedViews(entityType: ViewEntityType) {
  const tenantId = await currentTenantId();
  if (await requireUser()) return [];
  return db.savedView.findMany({
    where: { tenantId, entityType },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
}

export async function createSavedView(
  entityType: ViewEntityType,
  name: string,
  filters: Record<string, string>
) {
  const tenantId = await currentTenantId();
  const denied = await requireUser();
  if (denied) return denied;

  const trimmed = name.trim();
  if (!trimmed) return { error: "Name is required" };

  await db.savedView.create({
    data: {
      tenantId,
      entityType,
      name: trimmed,
      filters: filters as Prisma.InputJsonValue,
    },
  });

  revalidatePath(`/${entityType === "company" ? "companies" : entityType + "s"}`);
  return { success: true };
}

export async function deleteSavedView(id: number): Promise<{ error?: string; success?: true }> {
  const tenantId = await currentTenantId();
  const denied = await requireUser();
  if (denied) return denied;

  // Deleting a view that a campaign points at sets campaigns.audience_view_id
  // to NULL (onDelete: SetNull), and a campaign with no audience targets the
  // whole callable universe. Tidying up saved views on a Monday would then
  // quietly turn a 30 company segment into every company we are allowed to
  // contact. Refuse instead, and name the campaigns.
  const view = await db.savedView.findFirst({
    where: { id, tenantId },
    select: { id: true, campaignAudiences: { select: { name: true } } },
  });
  if (!view) return { error: "View not found" };
  if (view.campaignAudiences.length > 0) {
    // PROPOSAL (unreviewed HU)
    return {
      error: `This view is the send list of a campaign (${view.campaignAudiences.map((c) => c.name).join(", ")}). Remove it from the campaign first.`,
    };
  }

  await db.savedView.delete({ where: { id } });
  revalidatePath("/companies");
  revalidatePath("/persons");
  revalidatePath("/deals");
  revalidatePath("/tasks");
  revalidatePath("/campaigns");
  return { success: true };
}
