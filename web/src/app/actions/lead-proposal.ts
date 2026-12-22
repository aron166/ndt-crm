"use server";

import { revalidatePath } from "next/cache";
import { userLeadCtx } from "@/lib/actor";
import { decideProposal } from "@/lib/leads/proposals";

const TENANT_ID = 1;

/** A person answers what an integration proposed: close the lead, or leave it open. */
export async function answerLeadProposal(id: number, close: boolean): Promise<{ success: true } | { error: string }> {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(id) || id <= 0 || typeof close !== "boolean" || ctx.userId == null) return { error: "Érvénytelen kérés" };
  const res = await decideProposal(id, close, { ...ctx, userId: ctx.userId });
  revalidatePath("/", "layout"); // the menu counts too
  return res;
}
