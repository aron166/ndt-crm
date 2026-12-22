"use server";

import { revalidatePath } from "next/cache";
import { userLeadCtx } from "@/lib/actor";
import { lockHeldReply, startHeldReply } from "@/lib/leads/lifecycle-sweep";
import { REPLY_DISMISSED_EVENT } from "@/lib/leads/lifecycle";
import { dismissReason, findHeldReplies } from "@/lib/leads/reply-check";
import { changeLeadStatus } from "@/lib/leads/service";
import { db } from "@/lib/db";

const TENANT_ID = 1;
const DECIDED = "Ezt a választ már ellenőrizte valaki."; // PROPOSAL copy
const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;

/** The badges in the menu are drawn by the layout, so the whole tree is stale. */
const refresh = () => revalidatePath("/", "layout");

/** "Igen, lead": the reply joins the call list as a new lead; one with a no on it goes back as it was. */
export async function confirmReply(leadId: number): Promise<{ success: true } | { error: string }> {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  if (!validId(leadId)) return { error: "Lead nem található" };
  const started = await startHeldReply(ctx.tenantId, leadId, { userId: ctx.userId });
  refresh();
  return started ? { success: true } : { error: DECIDED };
}

/** "Nem lead": closed as lost, with the reason that fits the reply. No automation runs, nothing is sent. */
export async function dismissReply(leadId: number): Promise<{ success: true } | { error: string }> {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  if (!validId(leadId)) return { error: "Lead nem található" };
  const held = (await findHeldReplies(db, ctx.tenantId, leadId))[0];
  if (!held) { refresh(); return { error: DECIDED }; }
  let decided = false;
  const at = new Date();
  try {
    const res = await changeLeadStatus(leadId, "lost", ctx, {
      event: "lead_lost", lostReason: dismissReason(held.intent, held.no != null), fireAutomations: false,
      // Checked again under a lock: somebody may have said "lead" since.
      first: async (tx) => {
        const still = await lockHeldReply(tx, ctx.tenantId, leadId);
        if (still) {
          // Tells this close from every other one: only this one is reopened when they turn hot later (reopenOnHotReply).
          await tx.leadStatusHistory.create({
            data: { tenantId: ctx.tenantId, leadId, fromStatus: still.status, toStatus: still.status ?? "new", event: REPLY_DISMISSED_EVENT, actorUserId: ctx.userId, at },
          });
          return;
        }
        decided = true;
        throw new Error(DECIDED);
      },
    });
    if ("error" in res) return { error: res.error };
  } catch (err) {
    if (!decided) throw err;
    refresh();
    return { error: DECIDED };
  }
  refresh();
  return { success: true };
}
