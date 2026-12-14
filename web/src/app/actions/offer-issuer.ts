"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { offerConfigFromSettings, type OfferConfig } from "@/lib/offers/offer";

const TENANT_ID = 1;

export type OfferIssuer = OfferConfig["issuer"];
const FIELDS = ["brand", "website", "email", "phone", "legalName", "address", "taxNumber", "companyRegNo", "bankAccount"] as const;
const issuerInput = z.object(Object.fromEntries(FIELDS.map((f) => [f, z.string().max(200)])) as Record<(typeof FIELDS)[number], z.ZodString>);

/** The issuer printed on every árajánlat: tenants.settings.offers.issuer over the code defaults. */
export async function getOfferIssuer(): Promise<OfferIssuer> {
  const { userId } = await getActor(TENANT_ID);
  if (userId == null) throw new Error(NOT_A_CRM_USER);
  const t = await db.tenant.findUnique({ where: { id: TENANT_ID }, select: { settings: true } });
  return offerConfigFromSettings(t?.settings).issuer;
}

/**
 * Admin only: writes tenants.settings.offers.issuer in one statement, keeping every other key of
 * settings and of settings.offers. An empty field is removed, so it falls back to the code default
 * (brand, website, e-mail) or stops printing (legal facts).
 */
export async function saveOfferIssuer(input: Record<(typeof FIELDS)[number], string>) {
  const { userId } = await getActor(TENANT_ID);
  if (userId == null) return { error: NOT_A_CRM_USER };
  const actor = await db.user.findFirst({ where: { id: userId, tenantId: TENANT_ID }, select: { role: true } });
  if (actor?.role !== "admin") return { error: "Az ajánlattevő adatait csak admin módosíthatja" };
  const parsed = issuerInput.safeParse(input);
  if (!parsed.success) return { error: "Érvénytelen adat" };
  const issuer = Object.fromEntries(FIELDS.map((f) => [f, parsed.data[f].trim()]).filter(([, v]) => v !== ""));
  const before = await db.tenant.findUnique({ where: { id: TENANT_ID }, select: { settings: true } });
  await db.$executeRaw`
    UPDATE "tenants"
       SET "settings" = jsonb_set(COALESCE("settings", '{}'::jsonb), ARRAY['offers'],
             COALESCE("settings"->'offers', '{}'::jsonb) || jsonb_build_object('issuer', ${JSON.stringify(issuer)}::jsonb), true)
     WHERE "id" = ${TENANT_ID}`;
  audit("tenant", TENANT_ID, "update", { issuer: offerConfigFromSettings(before?.settings).issuer }, { issuer }, { tenantId: TENANT_ID });
  revalidatePath("/settings/issuer");
  return { ok: true as const };
}
