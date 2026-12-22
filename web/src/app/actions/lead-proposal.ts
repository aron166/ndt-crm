"use server";

import { revalidatePath } from "next/cache";
import { userLeadCtx } from "@/lib/actor";
import { syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import { decideProposal } from "@/lib/leads/decide-proposal";
import { db } from "@/lib/db";

const TENANT_ID = 1;

/** A person answers what an integration proposed: close the lead, or leave it open. */
export async function answerLeadProposal(id: number, close: boolean): Promise<{ success: true } | { error: string }> {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(id) || id <= 0 || typeof close !== "boolean" || ctx.userId == null) return { error: "Érvénytelen kérés" };
  const res = await decideProposal(id, close, { ...ctx, userId: ctx.userId });
  if (close && "success" in res) {
    // The agreed call is off, also in the calendar.
    const p = await db.leadProposal.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { leadId: true } });
    if (p) await syncLeadCallbackEvents(ctx.tenantId, p.leadId);
  }
  revalidatePath("/", "layout"); // the menu counts too
  return res;
}
