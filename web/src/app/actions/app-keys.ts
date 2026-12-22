"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { auditNow } from "@/lib/audit";
import { APP_KEY_SCOPES, generateAppKey, hashAppKey, parseScopes, type AppKeyScope } from "@/lib/app-key-auth";
import { getActor, requireAdmin } from "@/lib/actor";

const TENANT_ID = 1;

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
  const denied = await requireAdmin(TENANT_ID);
  if (denied) throw new Error(denied);

  const keys = await db.appApiKey.findMany({
    where: { tenantId: TENANT_ID },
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
  const denied = await requireAdmin(TENANT_ID);
  if (denied) return { error: denied };

  const slug = appSlug?.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40);
  if (!slug) return { error: "App azonosító kötelező" };
  const clean = cleanScopes(scopes);
  if (!clean) return { error: "Válassz legalább egy jogosultságot" };

  const plaintext = generateAppKey();
  const key = await db.appApiKey.create({
    data: { tenantId: TENANT_ID, appSlug: slug, keyHash: hashAppKey(plaintext), label: label?.trim().slice(0, 80) || null, scopes: clean.join(" ") },
    select: { id: true, appSlug: true },
  });

  const { email } = await getActor(TENANT_ID);
  await auditNow("app_api_key", key.id, "create", null, { appSlug: key.appSlug, scopes: clean, by: email }); // secret NEVER logged

  revalidatePath("/settings");
  return { success: true as const, plaintext, id: key.id, appSlug: key.appSlug, scopes: clean };
}

/** Replace the scope list of an active key. Takes effect on the key's next call (validated against the table every request). */
export async function updateAppApiKeyScopes(id: number, scopes: string[]) {
  const denied = await requireAdmin(TENANT_ID);
  if (denied) return { error: denied };

  if (!validId(id)) return { error: "Kulcs nem található" };
  const clean = cleanScopes(scopes);
  if (!clean) return { error: "Válassz legalább egy jogosultságot" };

  const key = await db.appApiKey.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { appSlug: true, isActive: true, scopes: true },
  });
  if (!key) return { error: "Kulcs nem található" };
  if (!key.isActive) return { error: "A visszavont kulcs nem módosítható" };
  // A scope list would cut a legacy key off its old routes for good (no way back to NULL), so: revoke and re-create.
  if (key.scopes == null) return { error: "Örökölt kulcs jogosultsága nem szerkeszthető: vond vissza, és hozz létre újat" };

  const res = await db.appApiKey.updateMany({ where: { id, tenantId: TENANT_ID, isActive: true }, data: { scopes: clean.join(" ") } });
  if (res.count === 0) return { error: "Kulcs nem található" };

  const { email } = await getActor(TENANT_ID);
  await auditNow("app_api_key", id, "update", { scopes: parseScopes(key.scopes) }, { scopes: clean, appSlug: key.appSlug, by: email });

  revalidatePath("/settings");
  return { success: true as const };
}

export async function revokeAppApiKey(id: number) {
  const denied = await requireAdmin(TENANT_ID);
  if (denied) return { error: denied };

  if (!validId(id)) return { error: "Kulcs nem található" };

  const key = await db.appApiKey.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { id: true, appSlug: true, isActive: true },
  });
  if (!key) return { error: "Kulcs nem található" };

  const res = await db.appApiKey.updateMany({
    where: { id, tenantId: TENANT_ID, isActive: true },
    data: { isActive: false },
  });
  if (res.count === 0) return { error: "A kulcs már vissza van vonva" };

  const { email } = await getActor(TENANT_ID);
  await auditNow("app_api_key", id, "update",
    { isActive: key.isActive },
    { isActive: false, revoked: true, appSlug: key.appSlug, by: email },
  );

  revalidatePath("/settings");
  return { success: true as const };
}

/** The last 20 create / scope edit / revoke lines for this tenant's keys. */
export async function listAppKeyAudit(): Promise<AppKeyAuditLine[]> {
  const denied = await requireAdmin(TENANT_ID);
  if (denied) throw new Error(denied);

  const rows = await db.auditLog.findMany({
    where: { tenantId: TENANT_ID, entityType: "app_api_key" },
    orderBy: { occurredAt: "desc" },
    take: 20,
    select: { id: true, action: true, occurredAt: true, changes: true },
  });
  return rows.map((r) => {
    const c = (r.changes ?? {}) as { before?: Record<string, unknown> | null; after?: Record<string, unknown> | null };
    const after = c.after ?? {};
    const list = (v: unknown) => (Array.isArray(v) ? v.join(" ") || "-" : "-");
    const change = after.revoked ? "visszavonva"
      : r.action === "create" ? `létrehozva: ${list(after.scopes)}`
      : `jogosultságok: ${list(c.before?.scopes)} -> ${list(after.scopes)}`;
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
