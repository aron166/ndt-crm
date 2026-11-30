import { cache } from "react";
import { crmUserIdForEmail } from "./crm-user";
import { createClient } from "./supabase/server";
import { sessionClaims } from "./supabase/claims";
import { db } from "./db";
import type { LeadCtx } from "./leads/service";

// Who is acting, as a `users` row id (the FK interactions.user_id /
// tasks.assigned_to_id need). Supabase Auth is the identity source; the `users`
// table is the CRM-side allow-list. A signed-in email that is NOT already a CRM
// user is rejected — signups are enabled on Supabase, so anyone could register
// and must not land in tenant 1 (Codex review 2026-09-04, Batch A #1). Invite
// flow today = Áron inserts the users row; RBAC later.
export interface Actor {
  userId: number | null;
  email: string | null;
}

export { normalizeEmail } from "./email";
import { normalizeEmail } from "./email";

// cache(): the root layout now resolves the actor (for the theme attribute)
// and so does (app)/layout, and the session check was a round-trip to the
// auth endpoint, not a local cookie read. Without this, every app page paid
// two of them (Vanda, #110).
export const getActor = cache(async (tenantId: number): Promise<Actor> => {
  const supabase = await createClient();
  const email = normalizeEmail((await sessionClaims(supabase))?.email);
  if (!email) return { userId: null, email: null };
  // Cached email → users.id (lib/crm-user.ts). The proxy resolved the same
  // email for this request, so this is normally free (2026-09-17 query pass).
  return { userId: await crmUserIdForEmail(tenantId, email), email };
});

import { NOT_A_CRM_USER } from "./crm-user-message";
export { NOT_A_CRM_USER };

/** Ctx for a signed-in user acting through the UI (server actions). */
export async function userLeadCtx(tenantId: number): Promise<LeadCtx | { error: string }> {
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };
  return { tenantId, userId, actor: "user" };
}

/**
 * The server action gate. Returns the denial MESSAGE (not an `{ error }`
 * object) so each action builds its own literal and TypeScript keeps
 * normalising object-literal return unions (see the note in actions/tasks.ts).
 * Every export of a "use server" file calls this (or userLeadCtx / getActor)
 * as its FIRST statement; src/test/actions/server-action-guard.test.ts enforces it.
 */
export async function requireCrmUser(tenantId: number): Promise<string | null> {
  const { userId } = await getActor(tenantId);
  return userId == null ? NOT_A_CRM_USER : null;
}

export const NOT_AN_ADMIN = "Ehhez adminisztrátori jogosultság kell."; // PROPOSAL copy

/** Like requireCrmUser, and the CRM user must also have users.role = "admin" in this tenant. */
export async function requireAdmin(tenantId: number): Promise<string | null> {
  const { userId } = await getActor(tenantId);
  if (userId == null) return NOT_A_CRM_USER;
  const u = await db.user.findFirst({ where: { id: userId, tenantId }, select: { role: true } });
  return u?.role?.trim().toLowerCase() === "admin" ? null : NOT_AN_ADMIN;
}
