"use server";

import { db } from "@/lib/db";
import { requireCrmUser, requirePermission } from "@/lib/actor";
import type { AuditEntityType } from "@/lib/audit";
import { currentTenantId } from "@/lib/access/current";

export async function getEntityHistory(type: AuditEntityType, id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) throw new Error(denied);
  if (type === "app_api_key" && (await requirePermission(tenantId, "api_keys.manage"))) throw new Error("Only an admin can see this");
  return db.auditLog.findMany({
    where: { tenantId, entityType: type, entityId: id },
    orderBy: { occurredAt: "desc" },
    take: 100,
  });
}
