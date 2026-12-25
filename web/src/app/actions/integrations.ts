"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { encrypt } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

export async function saveIntegrationCredential(slug: string, credentials: Record<string, string>) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };

  if (!slug || Object.keys(credentials).length === 0) return { error: "Missing data" };

  // Encrypt every value before storing — keys stay as plaintext labels.
  // "user:<id>" keys are per-user calendar links written only by the OAuth callback, never by a client.
  const encrypted: Record<string, string> = {};
  for (const [k, v] of Object.entries(credentials)) {
    if (k.startsWith("user:")) continue;
    encrypted[k] = encrypt(v);
  }

  // Was this an existing credential? Drives create-vs-update on the audit row.
  const existing = await db.integrationCredential.findUnique({
    where: { tenantId_integrationSlug: { tenantId, integrationSlug: slug } },
    select: { id: true },
  });

  // Google Calendar keeps each user's calendar link ("user:<id>") in the same row: re-saving the
  // client id/secret must not disconnect everyone.
  if (slug === "google_calendar") {
    const row = await db.integrationCredential.findUnique({
      where: { tenantId_integrationSlug: { tenantId, integrationSlug: slug } },
      select: { credentials: true },
    });
    for (const [k, v] of Object.entries((row?.credentials ?? {}) as Record<string, string>)) {
      if (k.startsWith("user:")) encrypted[k] = v;
    }
  }

  const saved = await db.integrationCredential.upsert({
    where: { tenantId_integrationSlug: { tenantId, integrationSlug: slug } },
    update: { credentials: encrypted as Prisma.InputJsonValue, isActive: true },
    create: { tenantId, integrationSlug: slug, credentials: encrypted as Prisma.InputJsonValue },
  });

  // SECURITY: never put the credential values (API keys) into the audit trail —
  // only the slug and which keys were set, plus active state.
  audit(
    "integration_credential",
    saved.id,
    existing ? "update" : "create",
    existing ? { integrationSlug: slug } : null,
    { integrationSlug: slug, keys: Object.keys(credentials), isActive: true },
  );

  revalidatePath("/settings");
  return { success: true };
}

export async function disconnectIntegration(slug: string) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) throw new Error(denied);

  const existing = await db.integrationCredential.findUnique({
    where: { tenantId_integrationSlug: { tenantId, integrationSlug: slug } },
    select: { id: true, isActive: true },
  });

  await db.integrationCredential.updateMany({
    where: { tenantId, integrationSlug: slug },
    data: { isActive: false },
  });

  if (existing) {
    audit(
      "integration_credential",
      existing.id,
      "update",
      { integrationSlug: slug, isActive: existing.isActive },
      { integrationSlug: slug, isActive: false },
    );
  }
  revalidatePath("/settings");
}
