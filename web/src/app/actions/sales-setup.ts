"use server";

import { revalidatePath } from "next/cache";
import { currentTenantId } from "@/lib/access/current";
import { requirePermission, userLeadCtx } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { FIELD_ON, OWN_FIELDS_KEY, withField, type FieldInput, type FieldOn, type OwnField } from "@/lib/own-fields";
import { SALES_RULES_KEY, salesRulesSchema, type SalesRules } from "@/lib/sales-rules";
import { ownFields, saveOwnValues } from "@/lib/sales-setup";
import { setTenantSettings } from "@/lib/tenant-settings";

type Done = { success: true } | { error: string };
const PAGE = "/settings/sales";

export async function saveSalesRules(input: SalesRules): Promise<Done> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const parsed = salesRulesSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const before = await setTenantSettings(tenantId, { [SALES_RULES_KEY]: parsed.data });
  await audit("tenant", tenantId, "update", before, { [SALES_RULES_KEY]: parsed.data }, { tenantId });
  revalidatePath(PAGE);
  return { success: true };
}

async function writeFields(tenantId: number, on: FieldOn, change: (fields: OwnField[]) => { fields: OwnField[] } | { error: string }): Promise<Done> {
  if (!FIELD_ON.includes(on)) return { error: "Invalid data" };
  // The list is one value: two admins at once wait for each other, or one of them loses a field.
  const saved = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "tenants" WHERE "id" = ${tenantId} FOR UPDATE`;
    const all = await ownFields(tenantId, tx);
    const next = change(all[on]);
    if ("error" in next) return next;
    const value = { ...all, [on]: next.fields };
    await setTenantSettings(tenantId, { [OWN_FIELDS_KEY]: value }, tx);
    return { all, value };
  });
  if ("error" in saved) return saved;
  const { all, value } = saved;
  await audit("tenant", tenantId, "update", { [OWN_FIELDS_KEY]: all }, { [OWN_FIELDS_KEY]: value }, { tenantId });
  revalidatePath(PAGE);
  return { success: true };
}

export async function saveOwnField(on: FieldOn, input: FieldInput): Promise<Done> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  return writeFields(tenantId, on, (fields) => withField(fields, input));
}

/** Off the screens. What was written in it stays, and is back when a field of the same name is added. */
export async function removeOwnField(on: FieldOn, key: string): Promise<Done> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  return writeFields(tenantId, on, (fields) => ({ fields: fields.filter((f) => f.key !== key) }));
}

/** Daily work: anyone who works here may fill them in. */
export async function saveOwnValuesAction(on: FieldOn, id: number, values: Record<string, string>): Promise<Done> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!FIELD_ON.includes(on) || !Number.isInteger(id) || !values || Object.values(values).some((v) => typeof v !== "string")) return { error: "Invalid data" };
  const r = await saveOwnValues(tenantId, on, id, values);
  if ("error" in r) return r;
  await audit(on === "company" ? "company" : "lead", id, "update", { own: r.before }, { own: r.after }, { tenantId });
  revalidatePath(on === "company" ? `/companies/${id}` : `/leads/${id}`);
  return { success: true };
}
