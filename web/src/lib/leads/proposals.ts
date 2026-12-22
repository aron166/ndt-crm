import { cache } from "react";
import { db } from "@/lib/db";
import type { LostReason } from "./lifecycle";
import { changeLeadStatus, type LeadCtx } from "./service";

// An integration may read a "no" in a mail, but only a person closes a lead (Áron, 2026-12-22).

/** Same signal again (next sync, or after a person said no to it): nothing new. */
export async function proposeLost(p: { tenantId: number; leadId: number; reason: LostReason; by: string; signalId: string }): Promise<boolean> {
  const { count } = await db.leadProposal.createMany({
    data: [{ tenantId: p.tenantId, leadId: p.leadId, toStatus: "lost", reason: p.reason, proposedBy: p.by, externalId: p.signalId }],
    skipDuplicates: true,
  });
  return count > 0;
}

const openPending = (tenantId: number) => ({ tenantId, status: "pending", lead: { outcome: "open", convertedDealId: null } });

/** Leads with a proposal nobody answered. One closed another way meanwhile needs no answer any more. */
export const proposedLeadIds = cache(async (tenantId: number): Promise<Set<number>> =>
  new Set((await db.leadProposal.findMany({ where: openPending(tenantId), select: { leadId: true } })).map((p) => p.leadId)));

export async function pendingProposal(tenantId: number, leadId: number) {
  return db.leadProposal.findFirst({
    where: { ...openPending(tenantId), leadId }, orderBy: { id: "desc" },
    select: { id: true, reason: true, proposedBy: true, createdAt: true },
  });
}

const DECIDED = "Erről már döntött valaki."; // PROPOSAL copy

/** `close` = the person agrees and the lead is lost; otherwise it stays open and the same mail never asks again. */
export async function decideProposal(id: number, close: boolean, ctx: LeadCtx & { userId: number }, now: Date = new Date()): Promise<{ success: true } | { error: string }> {
  const { tenantId, userId } = ctx;
  const p = await db.leadProposal.findFirst({ where: { ...openPending(tenantId), id }, select: { leadId: true, reason: true } });
  if (!p) return { error: DECIDED };
  const claim = (tx: Pick<typeof db, "leadProposal">) => tx.leadProposal.updateMany({
    where: { tenantId, leadId: p.leadId, status: "pending" }, data: { status: close ? "accepted" : "rejected", decidedById: userId, decidedAt: now },
  });
  if (!close) return (await claim(db)).count > 0 ? { success: true } : { error: DECIDED };
  let taken = false;
  try {
    const res = await changeLeadStatus(p.leadId, "lost", ctx, {
      event: "lead_lost", lostReason: p.reason as LostReason, lostNote: null, fireAutomations: false,
      // In the same transaction as the close: both happen or neither, and two clicks decide once.
      first: async (tx) => { if ((await claim(tx)).count === 0) { taken = true; throw new Error(DECIDED); } },
    });
    return "error" in res ? { error: res.error } : { success: true };
  } catch (err) {
    if (taken) return { error: DECIDED };
    throw err;
  }
}
