import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashAppKey } from "@/lib/app-key-auth";

const dbm = vi.hoisted(() => ({
  appApiKey: { findUnique: vi.fn(), update: vi.fn() },
  deal: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  dealStageProposal: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbm }));
const svc = vi.hoisted(() => ({ dealStageError: vi.fn(), moveDealToStage: vi.fn() }));
vi.mock("@/lib/deals/service", () => svc);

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
  for (const g of [dbm.deal, dbm.dealStageProposal]) Object.values(g).forEach((f) => f.mockReset());
  dbm.appApiKey.findUnique.mockReset();
  dbm.appApiKey.update.mockReset().mockReturnValue(Promise.resolve());
  svc.dealStageError.mockReset().mockResolvedValue(null);
  svc.moveDealToStage.mockReset();
  dbm.deal.findFirst.mockResolvedValue({ stageId: 1 });
  dbm.dealStageProposal.findFirst.mockResolvedValue(null);
  dbm.dealStageProposal.create.mockResolvedValue(row);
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
  it("400 on validation errors", async () => {
    expect((await post({ to_stage_id: 2 })).status).toBe(400);
    expect((await post({ deal_id: 3, to_stage_id: 2, x: 1 })).status).toBe(400);
    expect((await post({ deal_id: 3, to_stage_id: 2, reason: "a".repeat(1001) })).status).toBe(400);
  });
  it("a deal of another tenant is refused and nothing is created", async () => {
    svc.dealStageError.mockResolvedValue("Deal nem található");
    const r = await post({ deal_id: 3, to_stage_id: 2 });
    expect(r.status).toBe(400);
    expect(svc.dealStageError).toHaveBeenCalledWith(1, 3, 2);
    expect(dbm.dealStageProposal.create).not.toHaveBeenCalled();
  });
  it("201 create with proposedBy = appSlug, fromStageId = current stage, status pending", async () => {
    useKey("stage-proposals", 5);
    const r = await post({ deal_id: 3, to_stage_id: 2, reason: "r", external_id: "x1" });
    expect(r.status).toBe(201);
    const b = await r.json();
    expect(b).toMatchObject({ ok: true, created: true, proposal: { id: 11, dealId: 3, toStageId: 2, status: "pending" } });
    expect(dbm.dealStageProposal.create.mock.calls[0][0].data).toMatchObject({ tenantId: 5, dealId: 3, fromStageId: 1, toStageId: 2, status: "pending", proposedBy: "corvid", externalId: "x1", reason: "r" });
  });
  it("a repeated pending proposal answers 200 created:false", async () => {
    dbm.dealStageProposal.findFirst.mockResolvedValue(row);
    const r = await post({ deal_id: 3, to_stage_id: 2 });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, created: false, proposal: { id: 11 } });
    expect(dbm.dealStageProposal.create).not.toHaveBeenCalled();
  });
  it("400 when the deal already sits in that stage", async () => {
    dbm.deal.findFirst.mockResolvedValue({ stageId: 2 });
    expect((await post({ deal_id: 3, to_stage_id: 2 })).status).toBe(400);
    expect(dbm.dealStageProposal.create).not.toHaveBeenCalled();
  });
  it("never moves the deal", async () => {
    await post({ deal_id: 3, to_stage_id: 2 });
    expect(svc.moveDealToStage).not.toHaveBeenCalled();
    expect(dbm.deal.update).not.toHaveBeenCalled();
    expect(dbm.deal.updateMany).not.toHaveBeenCalled();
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
