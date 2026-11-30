import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/app-key-auth", () => ({ validateAppKey: vi.fn(async () => ({ keyId: 1, tenantId: 1, appSlug: "corvid" })), rateLimit: vi.fn(() => true) }));
const dbm = vi.hoisted(() => ({ deal: { findMany: vi.fn(), count: vi.fn() } }));
vi.mock("@/lib/db", () => ({ db: dbm }));

import { GET } from "./route";
import { dealListQuerySchema } from "@/lib/deals/api";

const get = (qs = "") => GET(new Request(`http://x/api/deals${qs}`, { headers: { authorization: "Bearer k" } }));

beforeEach(() => {
  dbm.deal.findMany.mockReset().mockResolvedValue([]);
  dbm.deal.count.mockReset().mockResolvedValue(0);
});

describe("GET /api/deals updated_since", () => {
  it("becomes where.updatedAt.gte; tenant and other filters preserved", async () => {
    expect((await get("?updated_since=2026-11-01T00:00:00Z&stage_id=3")).status).toBe(200);
    expect(dbm.deal.findMany.mock.calls[0][0].where).toEqual({ tenantId: 1, stageId: 3, updatedAt: { gte: new Date("2026-11-01T00:00:00Z") } });
    expect(dbm.deal.count.mock.calls[0][0].where.updatedAt.gte).toEqual(new Date("2026-11-01T00:00:00Z"));
  });
  it("invalid is 400", async () => {
    expect((await get("?updated_since=nope")).status).toBe(400);
    expect(dbm.deal.findMany).not.toHaveBeenCalled();
  });
  it("absent: no updatedAt in where", async () => {
    await get();
    expect(dbm.deal.findMany.mock.calls[0][0].where).toEqual({ tenantId: 1 });
  });
  it("schema: empty string is undefined", () => {
    expect(dealListQuerySchema.parse({ updated_since: "" }).updated_since).toBeUndefined();
  });
});
