"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { moveDealToStage } from "@/lib/deals/service";

const TENANT_ID = 1;

/** Accept moves the deal (same pipeline only); reject changes nothing on the deal. Pending proposals only. */
export async function decideStageProposal(id: number, decision: "accept" | "reject", note?: string): Promise<{ success: true } | { error: string }> {
  const { userId } = await getActor(TENANT_ID);
  if (userId == null) return { error: NOT_A_CRM_USER };

  const proposal = await db.dealStageProposal.findFirst({ where: { id, tenantId: TENANT_ID } });
  if (!proposal) return { error: "A javaslat nem található." };
  if (proposal.status !== "pending") return { error: "Erről a javaslatról már döntöttek." };

  if (decision === "accept") {
    const moved = await moveDealToStage(TENANT_ID, proposal.dealId, proposal.toStageId, {
      samePipeline: true,
      audit: { tenantId: TENANT_ID, actor: "user" },
    });
    if ("error" in moved) return { error: moved.error };
  }
  const res = await db.dealStageProposal.updateMany({
    where: { id, tenantId: TENANT_ID, status: "pending" },
    data: { status: decision === "accept" ? "accepted" : "rejected", decidedById: userId, decidedAt: new Date(), decisionNote: note?.trim().slice(0, 1000) || null },
  });
  if (res.count === 0) return { error: "Erről a javaslatról közben már döntöttek." };
  revalidatePath("/deals/proposals");
  revalidatePath("/deals");
  return { success: true };
}
