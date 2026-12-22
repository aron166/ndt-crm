import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashAppKey } from "@/lib/app-key-auth";

const dbm = vi.hoisted(() => ({
  appApiKey: { findUnique: vi.fn(), update: vi.fn() },
  suppression: { findMany: vi.fn(), count: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbm }));

import { GET } from "./route";

let nextId = 2000;
function useKey(plain: string, tenantId: number, scopes: string | null) {
  const id = nextId++;
  dbm.appApiKey.findUnique.mockImplementation(async ({ where }: { where: { keyHash: string } }) =>
    where.keyHash === hashAppKey(plain) ? { id, tenantId, appSlug: "corvid", isActive: true, keyHash: hashAppKey(plain), scopes } : null);
}
const get = (qs = "", token: string | null = "helm_test") =>
  GET(new Request(`http://x/api/suppressions${qs}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }));

beforeEach(() => {
  Object.values(dbm.suppression).forEach((f) => f.mockReset());
  dbm.appApiKey.findUnique.mockReset();
  dbm.appApiKey.update.mockReset().mockReturnValue(Promise.resolve());
  dbm.suppression.findMany.mockResolvedValue([]);
  dbm.suppression.count.mockResolvedValue(0);
});

describe("GET /api/suppressions", () => {
  it("401 without a header and for a bad key", async () => {
    useKey("helm_test", 1, "suppressions:read");
    expect((await get("", null)).status).toBe(401);
    expect((await get("", "helm_wrong")).status).toBe(401);
  });
  it("403 for scopes 'read' and for a legacy key", async () => {
    useKey("helm_test", 1, "read");
    expect((await get()).status).toBe(403);
    useKey("helm_test", 1, null);
    expect((await get()).status).toBe(403);
    expect(dbm.suppression.findMany).not.toHaveBeenCalled();
  });
  it("200 with suppressions:read; tenant from the key; id asc; paging envelope", async () => {
    useKey("helm_t2", 2, "suppressions:read");
    dbm.suppression.count.mockResolvedValue(30);
    dbm.suppression.findMany.mockResolvedValue([{ id: 4, email: null, domain: "acme.hu", channel: "email", createdAt: new Date("2026-11-02T00:00:00Z") }]);
    const r = await get("?page=2&page_size=10", "helm_t2");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, page: 2, page_size: 10, total: 30, total_pages: 3, items: [{ id: 4, domain: "acme.hu", createdAt: "2026-11-02T00:00:00.000Z" }] });
    const a = dbm.suppression.findMany.mock.calls[0][0];
    expect(a.where).toEqual({ tenantId: 2 });
    expect(a.orderBy).toEqual({ id: "asc" });
    expect(a).toMatchObject({ skip: 10, take: 10 });
  });
  it("note is never selected", async () => {
    useKey("helm_test", 1, "suppressions:read");
    await get();
    expect(Object.keys(dbm.suppression.findMany.mock.calls[0][0].select).sort()).toEqual(["channel", "createdAt", "domain", "email", "id", "requestedAt", "source"]);
  });
  it("updated_since filters createdAt >= it; invalid is 400; page_size=101 is 400", async () => {
    useKey("helm_test", 1, "suppressions:read");
    await get("?updated_since=2026-11-01");
    expect(dbm.suppression.findMany.mock.calls[0][0].where.createdAt.gte).toEqual(new Date("2026-11-01"));
    expect((await get("?updated_since=x")).status).toBe(400);
    expect((await get("?page_size=101")).status).toBe(400);
  });
});
