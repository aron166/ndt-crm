import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { sessionClaims } from "@/lib/supabase/claims";
import { membershipsOf, type MembershipRef } from "./membership";

/** Which business a person with several is working in. A wish, not a proof: only a business they belong to is accepted. */
export const TENANT_COOKIE = "helm_tenant";

/** No business. Matches no row, so a read finds nothing and a write breaks its foreign key. */
export const NO_TENANT = 0;

export function pickTenant(memberships: readonly MembershipRef[], wanted: string | undefined): number {
  return (memberships.find((m) => String(m.tenantId) === wanted) ?? memberships[0])?.tenantId ?? NO_TENANT;
}

/**
 * The business the signed-in person is working in. The only source of a tenant id for a page, a server action or a
 * session API route; never take one from the client. App keys and cron jobs carry their own.
 * It is not a permission check: requireCrmUser / requirePermission (lib/actor.ts) still decide.
 */
export const currentTenantId = cache(async (): Promise<number> => {
  const claims = await sessionClaims(await createClient());
  return pickTenant(await membershipsOf(claims?.email), (await cookies()).get(TENANT_COOKIE)?.value);
});
