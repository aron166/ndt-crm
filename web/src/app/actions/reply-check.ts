"use server";

import { revalidatePath } from "next/cache";
import { userLeadCtx } from "@/lib/actor";
import { lockHeldReply, startHeldReply } from "@/lib/leads/lifecycle-sweep";
import { REPLY_DISMISSED_EVENT } from "@/lib/leads/lifecycle";
import { dismissReason, findHeldReplies } from "@/lib/leads/reply-check";
import { changeLeadStatus } from "@/lib/leads/service";
import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

const DECIDED = "Someone has already checked this reply.";
const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;

/** The badges in the menu are drawn by the layout, so the whole tree is stale. */
const refresh = () => revalidatePath("/", "layout");

/** "Igen, lead": the reply joins the call list as a new lead. */
export async function confirmReply(leadId: number): Promise<{ success: true } | { error: string }> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!validId(leadId)) return { error: "Lead not found" };
  const started = await startHeldReply(ctx.tenantId, leadId, { userId: ctx.userId });
  refresh();
  return started ? { success: true } : { error: DECIDED };
}

/** "Nem lead": closed as lost, with the reason that fits the reply. No automation runs, nothing is sent. */
export async function dismissReply(leadId: number): Promise<{ success: true } | { error: string }> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!validId(leadId)) return { error: "Lead not found" };
  const held = (await findHeldReplies(db, ctx.tenantId, leadId))[0];
  if (!held) { refresh(); return { error: DECIDED }; }
  let decided = false;
  const at = new Date();
  try {
    const res = await changeLeadStatus(leadId, "lost", ctx, {
      event: "lead_lost", lostReason: dismissReason(held.intent), fireAutomations: false,
      // Checked again under a lock: somebody may have said "lead" since.
      first: async (tx) => {
        if (await lockHeldReply(tx, ctx.tenantId, leadId)) {
          // Tells this close from every other one: only this one is reopened when they turn hot later (reopenDismissedReply).
          await tx.leadStatusHistory.create({
            data: { tenantId: ctx.tenantId, leadId, fromStatus: "new", toStatus: "new", event: REPLY_DISMISSED_EVENT, actorUserId: ctx.userId, at },
          });
          return;
        }
        decided = true;
        throw new Error(DECIDED);
      },
    });
    if ("error" in res) return { error: en(res.error) };
  } catch (err) {
    if (!decided) throw err;
    refresh();
    return { error: DECIDED };
  }
  refresh();
  return { success: true };
}
