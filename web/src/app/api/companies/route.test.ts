import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashAppKey } from "@/lib/app-key-auth";

const dbm = vi.hoisted(() => ({
  appApiKey: { findUnique: vi.fn(), update: vi.fn() },
  company: { findMany: vi.fn(), count: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbm }));

import { GET } from "./route";

let nextId = 1000;
function useKey(plain: string, tenantId: number, scopes: string | null) {
  const id = nextId++; // a distinct keyId per test keeps the 30/min limit untripped
  dbm.appApiKey.findUnique.mockImplementation(async ({ where }: { where: { keyHash: string } }) =>
    where.keyHash === hashAppKey(plain) ? { id, tenantId, appSlug: "corvid", isActive: true, keyHash: hashAppKey(plain), scopes } : null);
}
const get = (qs = "", token: string | null = "helm_test") =>
  GET(new Request(`http://x/api/companies${qs}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }));

beforeEach(() => {
  Object.values(dbm.company).forEach((f) => f.mockReset());
  dbm.appApiKey.findUnique.mockReset();
  dbm.appApiKey.update.mockReset().mockReturnValue(Promise.resolve());
  dbm.company.findMany.mockResolvedValue([]);
  dbm.company.count.mockResolvedValue(0);
});

describe("GET /api/companies", () => {
  it("401 without a header and for a bad key", async () => {
    useKey("helm_test", 1, "companies:read");
    expect((await get("", null)).status).toBe(401);
    expect((await get("", "helm_wrong")).status).toBe(401);
  });
  it("403 for a scope-less other scope and for a legacy key", async () => {
    useKey("helm_test", 1, "read leads:write");
    expect((await get()).status).toBe(403);
    useKey("helm_test", 1, null);
    expect((await get()).status).toBe(403);
    expect(dbm.company.findMany).not.toHaveBeenCalled();
  });
  it("200 with companies:read; where uses the key's tenant and deletedAt null; stable order", async () => {
    useKey("helm_t2", 2, "companies:read");
    dbm.company.count.mockResolvedValue(51);
    dbm.company.findMany.mockResolvedValue([{ id: 7, name: "A", website: "https://www.Acme.hu/kapcsolat", updatedAt: new Date("2026-11-01T00:00:00Z") }]);
    const r = await get("?page_size=25", "helm_t2");
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b).toMatchObject({ ok: true, page: 1, page_size: 25, total: 51, total_pages: 3 });
    expect(b.items[0]).toMatchObject({ id: 7, domain: "acme.hu", updatedAt: "2026-11-01T00:00:00.000Z" });
    const a = dbm.company.findMany.mock.calls[0][0];
    expect(a.where).toMatchObject({ tenantId: 2, deletedAt: null });
    expect(a.orderBy).toEqual([{ updatedAt: "asc" }, { id: "asc" }]);
    expect(dbm.company.count.mock.calls[0][0].where).toMatchObject({ tenantId: 2, deletedAt: null });
  });
  it("domain is null without a website", async () => {
    useKey("helm_test", 1, "companies:read");
    dbm.company.findMany.mockResolvedValue([{ id: 1, name: "B", website: null }]);
    expect((await (await get()).json()).items[0].domain).toBeNull();
  });
  it("updated_since becomes where.updatedAt.gte; invalid is 400", async () => {
    useKey("helm_test", 1, "companies:read");
    expect((await get("?updated_since=2026-11-01T00:00:00Z")).status).toBe(200);
    expect(dbm.company.findMany.mock.calls[0][0].where.updatedAt.gte).toEqual(new Date("2026-11-01T00:00:00Z"));
    expect((await get("?updated_since=nope")).status).toBe(400);
  });
  it("no updated_since: no updatedAt in where; q searches the name case-insensitively; q of 1 char is 400", async () => {
    useKey("helm_test", 1, "companies:read");
    await get();
    expect(dbm.company.findMany.mock.calls[0][0].where).not.toHaveProperty("updatedAt");
    await get("?q=ac");
    expect(dbm.company.findMany.mock.calls[1][0].where.name).toEqual({ contains: "ac", mode: "insensitive" });
    expect((await get("?q=a")).status).toBe(400);
  });
  it("page_size=101 is 400", async () => {
    useKey("helm_test", 1, "companies:read");
    expect((await get("?page_size=101")).status).toBe(400);
  });
  it("selects only the public columns, no enrichment or notes", async () => {
    useKey("helm_test", 1, "companies:read");
    await get();
    const sel = dbm.company.findMany.mock.calls[0][0].select;
    expect(Object.keys(sel).sort()).toEqual(["accountType", "city", "country", "euVatNumber", "id", "name", "status", "updatedAt", "vatNumber", "website"]);
  });
});
