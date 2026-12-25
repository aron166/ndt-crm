import { describe, it, expect, vi, beforeEach } from "vitest";

// App-key screen actions against an in-memory app_api_keys table that the REAL
// app-key-auth reads too, so "revoke answers 401 at once" and "a scope edit
// applies on the next call" are proven end to end, not asserted on mocks.
// The REAL requirePermission/getActor run; only the Supabase session and tables are faked.

const h = vi.hoisted(() => {
  type Row = {
    id: number; tenantId: number; appSlug: string; keyHash: string; label: string | null;
    isActive: boolean; createdAt: Date; lastUsedAt: Date | null; scopes: string | null;
  };
  return {
    rows: [] as Row[],
    session: { email: null as string | null },
    users: [] as { id: number; tenantId: number; email: string; role: string; status: string; allow: string[] }[],
    audit: vi.fn(),
    auditFind: vi.fn(),
  };
});

const match = (r: (typeof h.rows)[number], w: Record<string, unknown>) =>
  Object.entries(w).every(([k, v]) => (r as Record<string, unknown>)[k] === v);

vi.mock("@/lib/db", () => ({
  db: {
    membership: {
      findMany: async () => h.users.filter((u) => u.status === "active").map((u) => ({ tenantId: u.tenantId, userId: u.id, user: { email: u.email } })),
      findFirst: async ({ where }: { where: { userId: number; tenantId: number } }) => {
        const u = h.users.find((x) => x.id === where.userId && x.tenantId === where.tenantId && x.status === "active");
        return u ? { role: u.role, allow: u.allow, deny: [] } : null;
      },
    },
    user: { findMany: async ({ where }: { where: { id: { in: number[] } } }) => h.users.filter((u) => where.id.in.includes(u.id)) },
    auditLog: { findMany: h.auditFind },
    appApiKey: {
      findMany: async ({ where, select }: { where: Record<string, unknown>; select: Record<string, boolean> }) =>
        h.rows.filter((r) => match(r, where)).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => select[k]))), // honours select, like Prisma
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const r = h.rows.find((x) => match(x, where));
        return r ? { ...r } : null; // a copy, like Prisma
      },
      findUnique: async ({ where }: { where: { keyHash: string } }) => h.rows.find((r) => r.keyHash === where.keyHash) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: h.rows.length + 1, createdAt: new Date(), lastUsedAt: null, isActive: true, label: null, scopes: null, ...data } as (typeof h.rows)[number];
        h.rows.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: number }; data: Record<string, unknown> }) => {
        const r = h.rows.find((x) => x.id === where.id)!;
        Object.assign(r, data);
        return r;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const hit = h.rows.filter((r) => match(r, where));
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
    },
  },
}));
vi.mock("@/lib/audit", () => ({ auditNow: h.audit }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/claims", () => ({ sessionClaims: async () => (h.session.email ? { sub: "s", email: h.session.email } : null) }));

import { createAppApiKey, listAppApiKeys, listAppKeyAudit, revokeAppApiKey, updateAppApiKeyScopes } from "@/app/actions/app-keys";
import { getEntityHistory } from "@/app/actions/audit";
import { revalidatePath } from "next/cache";
import { resolveAppKey } from "@/lib/app-key-auth";
import { CORVID_PRESET } from "@/lib/app-key-scopes";

let n = 0;
/** Sign in as a fresh user (unique email: lib/access/membership caches by email for 60 s). */
function signIn(tenantId: number, role: string) {
  const email = `u${++n}@t${tenantId}.test`;
  h.users.push({ id: 100 + n, tenantId, email, role, status: "active", allow: [] });
  h.session.email = email;
  return email;
}
const secretOf = (r: { plaintext?: string }) => r.plaintext ?? (() => { throw new Error("no plaintext"); })();
const call = (secret: string, method: string, path: string) =>
  resolveAppKey(new Request(`http://x${path}`, { method, headers: { authorization: `Bearer ${secret}` } }));

beforeEach(() => {
  h.rows.length = 0;
  h.users.length = 0;
  h.session.email = null;
  vi.clearAllMocks();
});

describe("only an admin of the tenant can use the key actions", () => {
  it("denies signed-out, non-user and non-admin callers on every export and touches nothing", async () => {
    const cases: Array<() => Promise<unknown>> = [
      () => listAppApiKeys(), () => listAppKeyAudit(),
      () => createAppApiKey("corvid", "l", ["read"]), () => updateAppApiKeyScopes(1, ["read"]), () => revokeAppApiKey(1),
    ];
    const attempt = async () => {
      for (const c of cases) {
        const r = await c().then((x) => x, (e: Error) => ({ error: e.message }));
        expect(r).toMatchObject({ error: expect.any(String) });
      }
    };
    await attempt(); // signed out
    h.session.email = "stranger@x.test"; // signed in, not in users
    await attempt();
    signIn(1, "manager");
    await attempt();
    signIn(1, "member");
    await attempt();
    signIn(2, "admin"); // admin of ANOTHER tenant
    await attempt();
    expect(h.rows).toHaveLength(0);
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("lets a tenant admin create, list, edit scopes and revoke", async () => {
    signIn(1, "admin");
    const created = await createAppApiKey("Corvid", "Corvid lab", [...CORVID_PRESET]);
    expect(created).toMatchObject({ success: true, appSlug: "corvid" });
    expect(await listAppApiKeys()).toHaveLength(1);
    expect(await updateAppApiKeyScopes(1, ["read"])).toEqual({ success: true });
    expect(await revokeAppApiKey(1)).toEqual({ success: true });
  });
});

describe("review follow-ups", () => {
  it("refuses a missing or non-integer id and touches no key", async () => {
    signIn(1, "admin");
    await createAppApiKey("corvid", "", ["read"]);
    for (const id of [undefined, null, 0, -1, 1.5, "1", {}] as unknown as number[]) {
      expect(await revokeAppApiKey(id)).toHaveProperty("error");
      expect(await updateAppApiKeyScopes(id, ["leads:write"])).toHaveProperty("error");
    }
    expect(h.rows[0]).toMatchObject({ isActive: true, scopes: "read" });
  });

  it("refreshes the page only after the audit line is written", async () => {
    signIn(1, "admin");
    let written = false;
    h.audit.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 5)); written = true; });
    vi.mocked(revalidatePath).mockImplementation(() => { expect(written).toBe(true); written = false; });
    await createAppApiKey("corvid", "", ["read"]);
    await updateAppApiKeyScopes(1, ["leads:write"]);
    await revokeAppApiKey(1);
    expect(revalidatePath).toHaveBeenCalledTimes(3);
    h.audit.mockReset();
    vi.mocked(revalidatePath).mockReset();
  });

  it("shows the key history to admins only", async () => {
    h.auditFind.mockResolvedValue([]);
    signIn(1, "member");
    await expect(getEntityHistory("app_api_key", 1)).rejects.toThrow();
    await expect(getEntityHistory("company", 1)).resolves.toEqual([]);
    signIn(1, "admin");
    await expect(getEntityHistory("app_api_key", 1)).resolves.toEqual([]);
  });
});

describe("tenant isolation", () => {
  it("never lists, edits or revokes another tenant's key", async () => {
    signIn(1, "admin");
    h.rows.push({ id: 50, tenantId: 2, appSlug: "other", keyHash: "h2", label: null, isActive: true, createdAt: new Date(), lastUsedAt: null, scopes: "read" });
    expect(await listAppApiKeys()).toEqual([]);
    expect(await updateAppApiKeyScopes(50, ["leads:write"])).toHaveProperty("error");
    expect(await revokeAppApiKey(50)).toHaveProperty("error");
    expect(h.rows[0]).toMatchObject({ isActive: true, scopes: "read" });
  });
});

describe("the secret", () => {
  it("is returned once at creation, stored only as a hash, and never listed again", async () => {
    signIn(1, "admin");
    const created = await createAppApiKey("corvid", "", ["read"]);
    const secret = secretOf(created);
    expect(secret).toMatch(/^helm_[0-9a-f]{48}$/);
    expect(JSON.stringify(h.rows)).not.toContain(secret);
    expect(JSON.stringify(await listAppApiKeys())).not.toMatch(/helm_|keyHash|key_hash/);
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain(secret);
    expect(await updateAppApiKeyScopes(1, ["read", "leads:write"])).not.toHaveProperty("plaintext");
  });

  it("refuses a key with no scopes or only unknown ones (new keys are never legacy)", async () => {
    signIn(1, "admin");
    expect(await createAppApiKey("corvid", "", [])).toHaveProperty("error");
    expect(await createAppApiKey("corvid", "", ["bogus"])).toHaveProperty("error");
    expect(await createAppApiKey("", "", ["read"])).toHaveProperty("error");
    expect(h.rows).toHaveLength(0);
  });
});

describe("effect on the API", () => {
  it("a scope edit applies on the next call, and revoke answers 401 at once", async () => {
    signIn(1, "admin");
    const created = await createAppApiKey("corvid", "", ["companies:read", "activities:write"]);
    const s = secretOf(created);
    expect(await call(s, "GET", "/api/companies")).toHaveProperty("key");
    expect(await call(s, "POST", "/api/activities")).toHaveProperty("key");
    expect(await call(s, "GET", "/api/suppressions")).toEqual({ status: 403 });

    await updateAppApiKeyScopes(1, ["companies:read", "suppressions:read"]);
    expect(await call(s, "POST", "/api/activities")).toEqual({ status: 403 });
    expect(await call(s, "GET", "/api/suppressions")).toHaveProperty("key");

    await revokeAppApiKey(1);
    expect(await call(s, "GET", "/api/companies")).toEqual({ status: 401 });
    expect(await call(s, "GET", "/api/suppressions")).toEqual({ status: 401 });
  });

  it("a revoked key cannot be edited back to life", async () => {
    signIn(1, "admin");
    await createAppApiKey("corvid", "", ["read"]);
    await revokeAppApiKey(1);
    expect(await updateAppApiKeyScopes(1, ["read"])).toHaveProperty("error");
    expect(h.rows[0].isActive).toBe(false);
  });

  it("a legacy NULL-scope key is listed as legacy (null) and keeps today's behaviour", async () => {
    signIn(1, "admin");
    h.rows.push({ id: 9, tenantId: 1, appSlug: "old", keyHash: "x", label: null, isActive: true, createdAt: new Date(), lastUsedAt: null, scopes: null });
    expect((await listAppApiKeys())[0].scopes).toBeNull();
  });
});

describe("review findings", () => {
  it("refuses to edit a legacy NULL-scope key (it would silently drop its old routes)", async () => {
    signIn(1, "admin");
    h.rows.push({ id: 9, tenantId: 1, appSlug: "old", keyHash: "x", label: null, isActive: true, createdAt: new Date(), lastUsedAt: null, scopes: null });
    expect(await updateAppApiKeyScopes(9, ["read"])).toHaveProperty("error");
    expect(h.rows[0].scopes).toBeNull();
  });

  it("revoking an already revoked key writes no second audit line", async () => {
    signIn(1, "admin");
    await createAppApiKey("corvid", "", ["read"]);
    await revokeAppApiKey(1);
    h.audit.mockClear();
    expect(await revokeAppApiKey(1)).toHaveProperty("error");
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("accepts a member who was given this one permission", async () => {
    signIn(1, "member");
    h.users[h.users.length - 1].allow = ["api_keys.manage"];
    expect(await listAppApiKeys()).toEqual([]);
  });
});

describe("audit", () => {
  it("writes one line per create, scope edit and revoke with who and what changed, never the secret", async () => {
    const email = signIn(1, "admin");
    const created = await createAppApiKey("corvid", "", ["read"]);
    await updateAppApiKeyScopes(1, ["read", "leads:write"]);
    await revokeAppApiKey(1);
    const calls = h.audit.mock.calls;
    expect(calls.map((c) => [c[0], c[2]])).toEqual([["app_api_key", "create"], ["app_api_key", "update"], ["app_api_key", "update"]]);
    expect(calls[1][3]).toMatchObject({ scopes: ["read"] });
    expect(calls[1][4]).toMatchObject({ scopes: ["read", "leads:write"], by: email });
    expect(calls[2][4]).toMatchObject({ isActive: false, revoked: true, by: email });
    expect(JSON.stringify(calls)).not.toContain(secretOf(created));
  });

  it("lists the recent audit lines of this tenant's keys with the actor", async () => {
    signIn(1, "admin");
    h.auditFind.mockResolvedValue([
      { id: 1, action: "update", entityId: 3, occurredAt: new Date("2026-11-30T10:00:00Z"), changes: { before: { scopes: ["read"] }, after: { scopes: ["read", "leads:write"], by: "a@b.test", appSlug: "corvid" } } },
    ]);
    const lines = await listAppKeyAudit();
    expect(h.auditFind).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 1, entityType: "app_api_key" }) }));
    expect(lines[0]).toMatchObject({ by: "a@b.test", appSlug: "corvid", action: "update" });
  });
});

describe("Corvid preset", () => {
  it("is exactly the scopes the connector needs", () => {
    expect([...CORVID_PRESET].sort()).toEqual(["activities:write", "companies:read", "leads:write", "stage-proposals", "suppressions:read"]);
  });
});
