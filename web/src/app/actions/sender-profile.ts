"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { getActor, NOT_A_CRM_USER, requirePermission } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { setTenantSettings } from "@/lib/tenant-settings";
import { z } from "zod";
import { normalizeSenderProfile, normalizeSenderPhone } from "@/lib/sender-profile";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

/** Why the sender details are locked: a running or paused campaign sends as this user, in this business or another. */
async function lockedBy(tenantId: number, userId: number): Promise<string | null> {
  const cs = await db.campaign.findMany({ where: { senderUserId: userId, status: { in: ["running", "paused"] } }, select: { name: true, tenantId: true } });
  const own = cs.find((c) => c.tenantId === tenantId);
  if (own) return lockedError(own.name);
  return cs.length ? "A campaign of another business is running or paused with this sender. The name and phone cannot change until it ends." : null;
}
// There is no "back to draft" button: an edit of a step or the daily cap does it (service.ts BACK_TO_DRAFT).
const lockedError = (name: string) =>
  `Campaign „${name}” is running or paused with this sender. After approval the sender name and phone cannot change. Change a step or the daily cap to make the campaign a draft, then save.`;
const phoneInput = z.object({ userId: z.number().int().positive(), phone: z.string().max(40) });
const phoneOf = (settings: unknown): string | null => {
  const v = (settings as { phone?: unknown } | null)?.phone;
  return typeof v === "string" && v ? v : null;
};

/** A sender's phone from the campaign hub: the user themself or an admin. Phone only, name untouched. */
export async function saveSenderPhone(input: { userId: number; phone: string }) {
  const tenantId = await currentTenantId();
  const { userId: actorId } = await getActor(tenantId);
  if (actorId == null) return { error: NOT_A_CRM_USER };
  const parsed = phoneInput.safeParse(input);
  if (!parsed.success) return { error: "Invalid data" };
  input = parsed.data;
  const target = await db.user.findFirst({ where: { id: input.userId, ...worksInTenant(tenantId) }, select: { id: true, settings: true } });
  if (!target) return { error: "User not found" };
  if (actorId !== input.userId) {
    const denied = await requirePermission(tenantId, "members.manage");
    if (denied) return { error: denied };
    // The phone belongs to the login, so it also goes on the letters of the other business.
    const elsewhere = await db.membership.findFirst({ where: { userId: input.userId, tenantId: { not: tenantId }, status: "active" }, select: { id: true } });
    if (elsewhere) return { error: "This person also works in another business, so only they can change their phone." };
  }
  const p = normalizeSenderPhone(input.phone);
  if (!p.ok) return { error: p.error };
  const phone = p.phone;
  const current = phoneOf(target.settings);
  const changed = phone !== current;
  if (changed) {
    const locked = await lockedBy(tenantId, input.userId);
    if (locked) return { error: locked };
  }
  const rows = phone == null
    ? await db.$executeRaw`
        UPDATE "users" SET "settings" = COALESCE("settings", '{}'::jsonb) - 'phone'
         WHERE "id" = ${input.userId}
           AND NOT EXISTS (SELECT 1 FROM "campaigns" c WHERE c."sender_user_id" = "users"."id" AND c."status" IN ('running', 'paused'))`
    : await db.$executeRaw`
        UPDATE "users" SET "settings" = jsonb_set(COALESCE("settings", '{}'::jsonb), ARRAY['phone'], ${JSON.stringify(phone)}::jsonb, true)
         WHERE "id" = ${input.userId}
           AND NOT EXISTS (SELECT 1 FROM "campaigns" c WHERE c."sender_user_id" = "users"."id" AND c."status" IN ('running', 'paused'))`;
  // 0 rows: gone, or a campaign of this sender was approved after the check above (the guard in the UPDATE, Vanda #216-1).
  if (rows === 0) {
    const locked = await lockedBy(tenantId, input.userId);
    if (!locked) return { error: "User not found" };
    if (changed) return { error: locked };
    return { ok: true as const, phone };
  }
  audit("user", input.userId, "update", { phone: current }, { phone });
  revalidatePath("/campaigns", "layout");
  revalidatePath("/settings/profile");
  return { ok: true as const, phone };
}

/**
 * The signed-in user's own sender name and phone: users.name and users.settings.phone, the two
 * values the e-mail preview and the launch check read (lib/campaigns/preview.ts). Only the caller's
 * own row is written. One statement with jsonb_set / `-` so the theme key in the same bag survives.
 */
export async function saveSenderProfile(input: { name: string; phone: string }) {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };
  const p = normalizeSenderProfile(input);
  if (!p.ok) return { error: p.error };

  const cur = await db.user.findFirst({ where: { id: userId }, select: { name: true, settings: true } });
  const changed = cur?.name !== p.name || phoneOf(cur?.settings) !== p.phone;
  if (changed) {
    const locked = await lockedBy(tenantId, userId);
    if (locked) return { error: locked };
  }

  const rows = p.phone == null
    ? await db.$executeRaw`
        UPDATE "users" SET "name" = ${p.name}, "settings" = COALESCE("settings", '{}'::jsonb) - 'phone'
         WHERE "id" = ${userId}
           AND NOT EXISTS (SELECT 1 FROM "campaigns" c WHERE c."sender_user_id" = "users"."id" AND c."status" IN ('running', 'paused'))`
    : await db.$executeRaw`
        UPDATE "users" SET "name" = ${p.name},
               "settings" = jsonb_set(COALESCE("settings", '{}'::jsonb), ARRAY['phone'], ${JSON.stringify(p.phone)}::jsonb, true)
         WHERE "id" = ${userId}
           AND NOT EXISTS (SELECT 1 FROM "campaigns" c WHERE c."sender_user_id" = "users"."id" AND c."status" IN ('running', 'paused'))`;
  if (rows === 0) {
    const locked = await lockedBy(tenantId, userId);
    if (!locked) return { error: NOT_A_CRM_USER };
    if (changed) return { error: locked };
    return { ok: true as const };
  }

  audit("user", userId, "update", null, { name: p.name, phone: p.phone });
  revalidatePath("/campaigns", "layout");
  revalidatePath("/settings");
  revalidatePath("/settings/profile");
  return { ok: true as const };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The reply-to address and the unsubscribe footer of every campaign e-mail of the business (tenants.settings).
 * Only these two keys are written (setTenantSettings), so a save of another settings screen is never reverted.
 */
export async function saveOutreachSettings(input: { replyTo: string; footer: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { ok: false, error: denied };
  const replyTo = input.replyTo.trim();
  if (replyTo && !EMAIL_RE.test(replyTo)) return { ok: false, error: "Invalid reply-to address" };
  const after = { outreachReplyTo: replyTo || null, outreachFooter: input.footer.trim() || null };
  const before = await setTenantSettings(tenantId, after);
  await audit("tenant", tenantId, "update",
    { outreachReplyTo: before.outreachReplyTo ?? null, outreachFooter: before.outreachFooter ?? null }, after);
  revalidatePath("/campaigns", "layout");
  revalidatePath("/settings/profile");
  return { ok: true };
}
