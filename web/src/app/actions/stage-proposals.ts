"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { moveDealToStage } from "@/lib/deals/service";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

/** Accept moves the deal (same pipeline only); reject changes nothing on the deal. Pending proposals only. */
export async function decideStageProposal(id: number, decision: "accept" | "reject", note?: string): Promise<{ success: true } | { error: string }> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };

  const proposal = await db.dealStageProposal.findFirst({ where: { id, tenantId } });
  if (!proposal) return { error: "Proposal not found." };
  if (proposal.status !== "pending") return { error: "This proposal has already been decided." };

  const decided = { decidedById: userId, decidedAt: new Date(), decisionNote: note?.trim().slice(0, 1000) || null };
  if (decision === "accept") {
    // A proposal made against a stage the deal has since left is stale: a person moved it meanwhile.
    const deal = await db.deal.findFirst({ where: { id: proposal.dealId, tenantId }, select: { stageId: true } });
    if (!deal) return { error: "Deal not found." };
    if (proposal.fromStageId != null && deal.stageId !== proposal.fromStageId) return { error: "The deal moved to another stage in the meantime, so the proposal is out of date." };
  }
  // Claim first, so a concurrent decision cannot win after the deal has moved.
  const claim = await db.dealStageProposal.updateMany({
    where: { id, tenantId, status: "pending" },
    data: { status: decision === "accept" ? "accepted" : "rejected", ...decided },
  });
  if (claim.count === 0) return { error: "This proposal was decided in the meantime." };
  if (decision === "accept") {
    const moved = await moveDealToStage(tenantId, proposal.dealId, proposal.toStageId, {
      samePipeline: true,
      audit: { tenantId, actor: "user" },
    });
    if ("error" in moved) {
      await db.dealStageProposal.updateMany({
        where: { id, tenantId, status: "accepted" },
        data: { status: "pending", decidedById: null, decidedAt: null, decisionNote: null },
      });
      return { error: en(moved.error) };
    }
  }
  revalidatePath("/deals/proposals");
  revalidatePath("/deals");
  return { success: true };
}
