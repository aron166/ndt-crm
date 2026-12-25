import { en } from "@/lib/en";
import { db } from "@/lib/db";
import type { LostReason } from "./lifecycle";
import { openPending } from "./proposals";
import { changeLeadStatus, type LeadCtx } from "./service";

const DECIDED = "Someone has already decided on this.";

/** `close` = the person agrees and the lead is lost; otherwise it stays open and the same mail never asks again. */
export async function decideProposal(id: number, close: boolean, ctx: LeadCtx & { userId: number }, now: Date = new Date()): Promise<{ success: true } | { error: string }> {
  const { tenantId, userId } = ctx;
  const p = await db.leadProposal.findFirst({ where: { ...openPending(tenantId), id }, select: { leadId: true, reason: true, proposedBy: true, note: true } });
  if (!p) return { error: DECIDED };
  const claim = (tx: Pick<typeof db, "leadProposal">) => tx.leadProposal.updateMany({
    // Not a newer one: that arrived after the page was drawn, so nobody has read it.
    where: { tenantId, leadId: p.leadId, status: "pending", id: { lte: id } }, data: { status: close ? "accepted" : "rejected", decidedById: userId, decidedAt: now },
  });
  if (!close) return (await claim(db)).count > 0 ? { success: true } : { error: DECIDED };
  let taken = false;
  try {
    const res = await changeLeadStatus(p.leadId, "lost", ctx, {
      event: "lead_lost", lostReason: p.reason as LostReason, lostNote: p.note ?? (p.reason === "other" ? `Jelezte: ${p.proposedBy}` : null), fireAutomations: false,
      // In the same transaction as the close: both happen or neither, and two clicks decide once.
      first: async (tx) => { if ((await claim(tx)).count === 0) { taken = true; throw new Error(DECIDED); } },
    });
    return "error" in res ? { error: en(res.error) } : { success: true };
  } catch (err) {
    if (taken) return { error: DECIDED };
    throw err;
  }
}
