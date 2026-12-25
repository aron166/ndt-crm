"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { auditNow } from "@/lib/audit";
import { APP_KEY_SCOPES, generateAppKey, hashAppKey, parseScopes, type AppKeyScope } from "@/lib/app-key-auth";
import { getActor, requirePermission } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

export interface AppKeyRow {
  id: number;
  appSlug: string;
  label: string | null;
  isActive: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  /** null = legacy key (old routes only). The secret is never part of this row. */
  scopes: AppKeyScope[] | null;
}

export interface AppKeyAuditLine {
  id: number;
  action: string;
  appSlug: string | null;
  by: string | null;
  at: string;
  /** Human-readable what-changed, built from the audit payload (never contains a secret). */
  change: string;
}

/** Server actions take any JSON: without this an undefined id would drop the filter and hit every key. */
const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;

/** Known scopes only, deduped; null when the input is empty or has an unknown entry (fail closed, no silent drop). */
function cleanScopes(input: unknown): AppKeyScope[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  if (!input.every((s) => (APP_KEY_SCOPES as readonly string[]).includes(s))) return null;
  return [...new Set(input as AppKeyScope[])];
}

export async function listAppApiKeys(): Promise<AppKeyRow[]> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "api_keys.manage");
  if (denied) throw new Error(denied);

  const keys = await db.appApiKey.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    select: { id: true, appSlug: true, label: true, isActive: true, createdAt: true, lastUsedAt: true, scopes: true },
  });
  return keys.map((k) => ({
    ...k,
    scopes: parseScopes(k.scopes),
    createdAt: k.createdAt.toISOString(),
    lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
  }));
}

/**
 * Create a new per-app API key. The plaintext is returned ONCE here and never
 * stored — only its SHA-256 hash is persisted. New keys always carry scopes
 * (at least one); only keys created before the scope screen are legacy (NULL).
 */
export async function createAppApiKey(appSlug: string, label: string | undefined, scopes: string[]) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "api_keys.manage");
  if (denied) return { error: denied };

  const slug = appSlug?.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40);
  if (!slug) return { error: "App ID is required" };
  const clean = cleanScopes(scopes);
  if (!clean) return { error: "Pick at least one permission" };

  const plaintext = generateAppKey();
  const key = await db.appApiKey.create({
    data: { tenantId, appSlug: slug, keyHash: hashAppKey(plaintext), label: label?.trim().slice(0, 80) || null, scopes: clean.join(" ") },
    select: { id: true, appSlug: true },
  });

  const { email } = await getActor(tenantId);
  await auditNow("app_api_key", key.id, "create", null, { appSlug: key.appSlug, scopes: clean, by: email }); // secret NEVER logged

  revalidatePath("/settings");
  return { success: true as const, plaintext, id: key.id, appSlug: key.appSlug, scopes: clean };
}

/** Replace the scope list of an active key. Takes effect on the key's next call (validated against the table every request). */
export async function updateAppApiKeyScopes(id: number, scopes: string[]) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "api_keys.manage");
  if (denied) return { error: denied };

  if (!validId(id)) return { error: "Key not found" };
  const clean = cleanScopes(scopes);
  if (!clean) return { error: "Pick at least one permission" };

  const key = await db.appApiKey.findFirst({
    where: { id, tenantId },
    select: { appSlug: true, isActive: true, scopes: true },
  });
  if (!key) return { error: "Key not found" };
  if (!key.isActive) return { error: "A revoked key cannot be changed" };
  // A scope list would cut a legacy key off its old routes for good (no way back to NULL), so: revoke and re-create.
  if (key.scopes == null) return { error: "A legacy key's permissions cannot be edited: revoke it and create a new one" };

  const res = await db.appApiKey.updateMany({ where: { id, tenantId, isActive: true }, data: { scopes: clean.join(" ") } });
  if (res.count === 0) return { error: "Key not found" };

  const { email } = await getActor(tenantId);
  await auditNow("app_api_key", id, "update", { scopes: parseScopes(key.scopes) }, { scopes: clean, appSlug: key.appSlug, by: email });

  revalidatePath("/settings");
  return { success: true as const };
}

export async function revokeAppApiKey(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "api_keys.manage");
  if (denied) return { error: denied };

  if (!validId(id)) return { error: "Key not found" };

  const key = await db.appApiKey.findFirst({
    where: { id, tenantId },
    select: { id: true, appSlug: true, isActive: true },
  });
  if (!key) return { error: "Key not found" };

  const res = await db.appApiKey.updateMany({
    where: { id, tenantId, isActive: true },
    data: { isActive: false },
  });
  if (res.count === 0) return { error: "The key is already revoked" };

  const { email } = await getActor(tenantId);
  await auditNow("app_api_key", id, "update",
    { isActive: key.isActive },
    { isActive: false, revoked: true, appSlug: key.appSlug, by: email },
  );

  revalidatePath("/settings");
  return { success: true as const };
}

/** The last 20 create / scope edit / revoke lines for this tenant's keys. */
export async function listAppKeyAudit(): Promise<AppKeyAuditLine[]> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "api_keys.manage");
  if (denied) throw new Error(denied);

  const rows = await db.auditLog.findMany({
    where: { tenantId, entityType: "app_api_key" },
    orderBy: { occurredAt: "desc" },
    take: 20,
    select: { id: true, action: true, occurredAt: true, changes: true },
  });
  return rows.map((r) => {
    const c = (r.changes ?? {}) as { before?: Record<string, unknown> | null; after?: Record<string, unknown> | null };
    const after = c.after ?? {};
    const list = (v: unknown) => (Array.isArray(v) ? v.join(" ") || "-" : "-");
    const change = after.revoked ? "revoked"
      : r.action === "create" ? `created: ${list(after.scopes)}`
      : `permissions: ${list(c.before?.scopes)} -> ${list(after.scopes)}`;
    return {
      id: r.id,
      action: r.action,
      appSlug: typeof after.appSlug === "string" ? after.appSlug : null,
      by: typeof after.by === "string" ? after.by : null,
      at: r.occurredAt.toISOString(),
      change,
    };
  });
}
