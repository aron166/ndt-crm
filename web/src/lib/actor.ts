import { cache } from "react";
import { membershipsOf, userCan } from "./access/membership";
import { deniedMessage, type Permission } from "./access/permissions";
import { createClient } from "./supabase/server";
import { sessionClaims } from "./supabase/claims";
import type { LeadCtx } from "./leads/service";

// Who is acting, as a `users` row id (the FK interactions.user_id / tasks.assigned_to_id need). Supabase Auth proves the
// email; an active membership in the business (lib/access/membership.ts) makes it a CRM user there. Signups are open on
// Supabase, so an email without a membership is rejected.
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
  // Cached (lib/access/membership.ts), and the proxy resolved the same email for this request, so this is normally free.
  return { userId: (await membershipsOf(email)).find((m) => m.tenantId === tenantId)?.userId ?? null, email };
});

import { NOT_A_CRM_USER } from "./crm-user-message";
export { NOT_A_CRM_USER };

/** Ctx for a signed-in user acting through the UI (server actions); with `permission`, only for someone who holds it. */
export async function userLeadCtx(tenantId: number, permission?: Permission): Promise<LeadCtx | { error: string }> {
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };
  if (permission && !(await userCan(tenantId, userId, permission))) return { error: deniedMessage(permission) };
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

/** Like requireCrmUser, and the person must hold this permission in this business (lib/access/permissions.ts). */
export async function requirePermission(tenantId: number, permission: Permission): Promise<string | null> {
  const { userId } = await getActor(tenantId);
  if (userId == null) return NOT_A_CRM_USER;
  return (await userCan(tenantId, userId, permission)) ? null : deniedMessage(permission);
}
