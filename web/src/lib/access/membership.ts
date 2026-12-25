import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { normalizeEmail } from "@/lib/email";
import { permissionsOf, type Permission } from "./permissions";

// Who belongs to which business. `users` is a login, `memberships` is that login in one business with a role.
// Supabase signups are open, so an active membership is the allow-list: no membership, no CRM.
// No Next imports here: the proxy uses this file too.

export interface MembershipRef {
  tenantId: number;
  userId: number;
}

/**
 * ponytail: in-memory cache per server instance; someone who is disabled keeps access for up to 60 s on a warm
 * instance. What they may DO is read fresh every time (userCan).
 */
const TTL_MS = 60_000;
const cache = new Map<string, { list: MembershipRef[]; at: number }>();

/** The active memberships of a login email, oldest business first. Empty = not a CRM user. */
export async function membershipsOf(rawEmail: string | null | undefined): Promise<MembershipRef[]> {
  const email = normalizeEmail(rawEmail);
  if (!email) return [];
  const hit = cache.get(email);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.list;
  // ponytail: a handful of logins, compared normalized in memory (Gmail dots and +tags). Store a normalized column
  // when there are thousands.
  const rows = await db.membership.findMany({
    where: { status: "active" },
    select: { tenantId: true, userId: true, user: { select: { email: true } } },
    orderBy: [{ tenantId: "asc" }, { userId: "asc" }],
  });
  const list = rows.filter((m) => normalizeEmail(m.user.email) === email).map(({ tenantId, userId }) => ({ tenantId, userId }));
  cache.set(email, { list, at: Date.now() });
  return list;
}

/** May this user do this in this business? Read fresh: a permission taken away is gone at once. */
export async function userCan(tenantId: number, userId: number, permission: Permission): Promise<boolean> {
  return (await userPermissions(tenantId, userId)).includes(permission);
}

export async function userPermissions(tenantId: number, userId: number): Promise<Permission[]> {
  const m = await db.membership.findFirst({ where: { tenantId, userId, status: "active" }, select: { role: true, allow: true, deny: true } });
  return m ? permissionsOf(m) : [];
}

/** `db.user` filter: everyone who works or worked in this business. For names on old records. */
export const everInTenant = (tenantId: number) => ({ memberships: { some: { tenantId } } }) satisfies Prisma.UserWhereInput;

/** `db.user` filter: people working in this business now. For anything new: owners, assignees, senders. */
export const worksInTenant = (tenantId: number) => ({ memberships: { some: { tenantId, status: "active" } } }) satisfies Prisma.UserWhereInput;
