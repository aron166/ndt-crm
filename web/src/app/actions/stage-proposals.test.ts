import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { moveDealToStage } from "@/lib/deals/service";
import { decideStageProposal } from "./stage-proposals";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: vi.fn(), NOT_A_CRM_USER: "nope" }));
vi.mock("@/lib/deals/service", () => ({ moveDealToStage: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { dealStageProposal: { findFirst: vi.fn(), updateMany: vi.fn() }, deal: { findFirst: vi.fn() } } }));

const p = (db as unknown as { dealStageProposal: Record<string, ReturnType<typeof vi.fn>> }).dealStageProposal;
const dealM = (db as unknown as { deal: { findFirst: ReturnType<typeof vi.fn> } }).deal;
const move = vi.mocked(moveDealToStage);
const pending = { id: 1, tenantId: 1, dealId: 3, fromStageId: 1, toStageId: 2, status: "pending" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getActor).mockResolvedValue({ userId: 7, email: "a@b.hu" });
  p.findFirst.mockResolvedValue(pending);
  dealM.findFirst.mockResolvedValue({ stageId: 1 });
  p.updateMany.mockResolvedValue({ count: 1 });
  move.mockResolvedValue({ success: true, changed: true });
});

describe("decideStageProposal", () => {
  it("refuses a non-CRM user and writes nothing", async () => {
    vi.mocked(getActor).mockResolvedValue({ userId: null, email: null });
    expect(await decideStageProposal(1, "accept")).toEqual({ error: "nope" });
    expect(p.findFirst).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
    expect(p.updateMany).not.toHaveBeenCalled();
  });
  it("accept moves the deal in the same pipeline and marks accepted", async () => {
    expect(await decideStageProposal(1, "accept", " ok ")).toEqual({ success: true });
    expect(move).toHaveBeenCalledWith(1, 3, 2, { samePipeline: true, audit: { tenantId: 1, actor: "user" } });
    const a = p.updateMany.mock.calls[0][0];
    expect(a.where).toEqual({ id: 1, tenantId: 1, status: "pending" });
    expect(a.data).toMatchObject({ status: "accepted", decidedById: 7, decisionNote: "ok" });
  });
  it("a failed move leaves the proposal pending", async () => {
    move.mockResolvedValue({ error: "Szakasz nem található" });
    expect(await decideStageProposal(1, "accept")).toEqual({ error: "Szakasz nem található" });
    // claimed first, then released again so the proposal is pending
    expect(p.updateMany.mock.calls.at(-1)![0].data).toMatchObject({ status: "pending", decidedById: null });
  });
  it("reject does not move the deal", async () => {
    expect(await decideStageProposal(1, "reject")).toEqual({ success: true });
    expect(move).not.toHaveBeenCalled();
    expect(p.updateMany.mock.calls[0][0].data).toMatchObject({ status: "rejected", decisionNote: null });
  });
  it("another tenant's proposal is not found (lookup carries tenant 1)", async () => {
    p.findFirst.mockResolvedValue(null);
    expect("error" in (await decideStageProposal(9, "accept"))).toBe(true);
    expect(p.findFirst.mock.calls[0][0].where).toEqual({ id: 9, tenantId: 1 });
    expect(move).not.toHaveBeenCalled();
  });
  it("an already-decided proposal is refused", async () => {
    p.findFirst.mockResolvedValue({ ...pending, status: "accepted" });
    expect("error" in (await decideStageProposal(1, "accept"))).toBe(true);
    expect(move).not.toHaveBeenCalled();
  });
  it("someone deciding first (count 0) is reported", async () => {
    p.updateMany.mockResolvedValue({ count: 0 });
    expect("error" in (await decideStageProposal(1, "reject"))).toBe(true);
  });

  it("claims the proposal BEFORE moving the deal (a concurrent reject cannot win after the move)", async () => {
    const order: string[] = [];
    p.updateMany.mockImplementation(async () => { order.push("claim"); return { count: 1 }; });
    move.mockImplementation(async () => { order.push("move"); return { success: true, changed: true }; });
    await decideStageProposal(1, "accept");
    expect(order).toEqual(["claim", "move"]);
  });
  it("losing the claim moves nothing", async () => {
    p.updateMany.mockResolvedValue({ count: 0 });
    expect("error" in (await decideStageProposal(1, "accept"))).toBe(true);
    expect(move).not.toHaveBeenCalled();
  });
  it("a stale accept (the deal left the proposed-from stage) is refused and moves nothing", async () => {
    dealM.findFirst.mockResolvedValue({ stageId: 9 });
    expect("error" in (await decideStageProposal(1, "accept"))).toBe(true);
    expect(move).not.toHaveBeenCalled();
    expect(p.updateMany).not.toHaveBeenCalled();
  });
});
