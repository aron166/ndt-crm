import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashAppKey } from "@/lib/app-key-auth";

const dbm = vi.hoisted(() => ({
  appApiKey: { findUnique: vi.fn(), update: vi.fn() },
  dealStageProposal: { findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbm }));

import { GET, POST } from "./route";

let nextId = 4000;
function useKey(scopes: string | null, tenantId = 1) {
  const id = nextId++;
  dbm.appApiKey.findUnique.mockImplementation(async ({ where }: { where: { keyHash: string } }) =>
    where.keyHash === hashAppKey("helm_test") ? { id, tenantId, appSlug: "corvid", isActive: true, keyHash: hashAppKey("helm_test"), scopes } : null);
}
const post = (body: unknown, token: string | null = "helm_test") =>
  POST(new Request("http://x/api/stage-proposals", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }));
const get = (qs = "", token: string | null = "helm_test") =>
  GET(new Request(`http://x/api/stage-proposals${qs}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }));

const row = { id: 11, dealId: 3, fromStageId: 1, toStageId: 2, reason: "r", status: "pending", externalId: null, createdAt: new Date("2026-11-30T00:00:00Z"), decidedAt: null, decisionNote: null };

beforeEach(() => {
  Object.values(dbm.dealStageProposal).forEach((f) => f.mockReset());
  dbm.appApiKey.findUnique.mockReset();
  dbm.appApiKey.update.mockReset().mockReturnValue(Promise.resolve());
  dbm.dealStageProposal.findMany.mockResolvedValue([row]);
  dbm.dealStageProposal.count.mockResolvedValue(1);
  useKey("stage-proposals");
});

describe("/api/stage-proposals", () => {
  it("401 without or with a bad key (both methods)", async () => {
    expect((await post({ deal_id: 3, to_stage_id: 2 }, null)).status).toBe(401);
    expect((await get("", "helm_bad")).status).toBe(401);
  });
  it("403 for another scope and a legacy key (both methods)", async () => {
    useKey("companies:read");
    expect((await post({ deal_id: 3, to_stage_id: 2 })).status).toBe(403);
    expect((await get()).status).toBe(403);
    useKey(null);
    expect((await post({ deal_id: 3, to_stage_id: 2 })).status).toBe(403);
    expect((await get()).status).toBe(403);
    expect(dbm.dealStageProposal.create).not.toHaveBeenCalled();
  });
  it("a new proposal is answered 410 and nothing is written: jobs come from accepted offers", async () => {
    const r = await post({ deal_id: 3, to_stage_id: 2 });
    expect(r.status).toBe(410);
    expect(await r.json()).toEqual({ error: "Jobs now come from accepted offers. The old deals can only be read." });
    expect(dbm.dealStageProposal.create).not.toHaveBeenCalled();
  });
  it("GET is limited to the key's tenant and app, newest first", async () => {
    useKey("stage-proposals", 6);
    const r = await get("?status=pending&deal_id=3");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, total: 1, items: [{ id: 11 }] });
    const a = dbm.dealStageProposal.findMany.mock.calls[0][0];
    expect(a.where).toMatchObject({ tenantId: 6, proposedBy: "corvid", status: "pending", dealId: 3 });
    expect(a.orderBy).toEqual({ id: "desc" });
    expect(dbm.dealStageProposal.count.mock.calls[0][0].where).toMatchObject({ tenantId: 6, proposedBy: "corvid" });
  });
  it("GET 400 on a bad status", async () => {
    expect((await get("?status=nope")).status).toBe(400);
  });
});
