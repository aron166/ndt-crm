import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/access/current");
const h = vi.hoisted(() => ({ email: null as string | null, cookie: undefined as string | undefined, rows: [] as { tenantId: number; userId: number; role: string; status: string; allow: string[]; deny: string[]; user: { email: string } }[] }));
vi.mock("@/lib/db", () => ({
  db: { membership: {
    findMany: async ({ where }: { where: { status: string } }) => h.rows.filter((r) => r.status === where.status),
    findFirst: async ({ where: w }: { where: { tenantId: number; userId: number; status: string } }) =>
      h.rows.find((r) => r.tenantId === w.tenantId && r.userId === w.userId && r.status === w.status) ?? null,
  } },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/claims", () => ({ sessionClaims: async () => (h.email ? { sub: "s", email: h.email } : null) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (h.cookie === undefined ? undefined : { value: h.cookie }) }) }));

import { currentTenantId, NO_TENANT } from "./current";
import { ALL_PERMISSIONS, permissionsOf } from "./permissions";
import { requireCrmUser, requirePermission, userLeadCtx } from "@/lib/actor";

const row = (tenantId: number, userId: number, email: string, role = "member", over: Partial<(typeof h.rows)[number]> = {}) =>
  h.rows.push({ tenantId, userId, role, status: "active", allow: [], deny: [], user: { email }, ...over });
let n = 0;
const fresh = () => `p${++n}@x.test`; // the membership list is cached per email for a minute

beforeEach(() => { h.rows.length = 0; h.email = null; h.cookie = undefined; });

describe("what a role may do", () => {
  it("an admin may do everything, a manager all but settings and access, a member only the daily work", () => {
    expect(permissionsOf({ role: "admin" })).toEqual(ALL_PERMISSIONS);
    expect(permissionsOf({ role: "manager" })).toEqual(["records.delete", "records.export", "campaigns.operate"]);
    expect(permissionsOf({ role: "member" })).toEqual([]);
  });
  it("a personal exception adds or takes away, and deny wins", () => {
    expect(permissionsOf({ role: "member", allow: ["records.export"] })).toEqual(["records.export"]);
    expect(permissionsOf({ role: "admin", deny: ["records.delete"] })).not.toContain("records.delete");
    expect(permissionsOf({ role: "member", allow: ["records.export"], deny: ["records.export"] })).toEqual([]);
  });
  it("an unknown role or permission gives nothing", () => {
    expect(permissionsOf({ role: "owner" })).toEqual([]);
    expect(permissionsOf({ role: "toString", allow: ["everything"] })).toEqual([]);
  });
});

describe("which business a person works in", () => {
  it("comes from their membership; no session or no membership is no business", async () => {
    expect(await currentTenantId()).toBe(NO_TENANT);
    h.email = fresh();
    expect(await currentTenantId()).toBe(NO_TENANT);
    h.email = fresh(); row(7, 1, h.email);
    expect(await currentTenantId()).toBe(7);
  });
  it("the cookie chooses among their own businesses and never opens another one", async () => {
    h.email = fresh(); row(3, 1, h.email); row(7, 1, h.email); row(9, 2, fresh());
    expect(await currentTenantId()).toBe(3);
    h.cookie = "7";
    expect(await currentTenantId()).toBe(7);
    for (const bad of ["9", "0", "", "7 OR 1=1", "07", "-7"]) {
      h.cookie = bad;
      expect(await currentTenantId()).toBe(3);
    }
  });
  it("a disabled membership opens nothing", async () => {
    h.email = fresh(); row(3, 1, h.email, "admin", { status: "disabled" });
    expect(await currentTenantId()).toBe(NO_TENANT);
    expect(await requireCrmUser(3)).toBeTruthy();
    expect(await requirePermission(3, "records.delete")).toBeTruthy();
  });
});

describe("the gates", () => {
  it("being an admin in one business gives nothing in another", async () => {
    h.email = fresh(); row(3, 1, h.email, "admin"); row(7, 1, h.email, "member");
    expect(await requirePermission(3, "settings.manage")).toBeNull();
    expect(await requirePermission(7, "settings.manage")).toMatch(/admin/);
    expect(await requirePermission(8, "settings.manage")).toBeTruthy();
    expect(await userLeadCtx(7)).toMatchObject({ tenantId: 7, userId: 1 });
    expect(await userLeadCtx(7, "records.delete")).toHaveProperty("error");
    expect(await userLeadCtx(3, "records.delete")).toMatchObject({ tenantId: 3 });
  });
  it("a permission taken away is gone on the next click, not after the cache", async () => {
    h.email = fresh(); row(3, 1, h.email, "manager");
    expect(await requirePermission(3, "records.delete")).toBeNull();
    h.rows[0].deny = ["records.delete"];
    expect(await requirePermission(3, "records.delete")).toBeTruthy();
  });
  it("Gmail spellings of one mailbox are one person", async () => {
    h.email = "some.one+crm@gmail.com"; row(3, 1, "Someone@gmail.com");
    expect(await requireCrmUser(3)).toBeNull();
  });
});
