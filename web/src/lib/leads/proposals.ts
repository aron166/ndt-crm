import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { LostReason } from "./lifecycle";

// An integration may read a "no" in a mail or a call, but only a person closes a lead (Áron, 2026-12-22).
// Answering one is decide-proposal.ts; while one waits, nobody is to call the lead (do-not-call.ts).

type Client = Pick<Prisma.TransactionClient, "leadProposal">;

/** Same signal again (next sync, or after a person said no to it): nothing new. */
export async function proposeLost(
  p: { tenantId: number; leadId: number; reason: LostReason; by: string; signalId: string; note?: string | null }, client: Client = db,
): Promise<boolean> {
  const { count } = await client.leadProposal.createMany({
    data: [{ tenantId: p.tenantId, leadId: p.leadId, toStatus: "lost", reason: p.reason, proposedBy: p.by, externalId: p.signalId, note: p.note?.trim().slice(0, 500) || null }],
    skipDuplicates: true,
  });
  return count > 0;
}

/** The question is out of date: they wrote that they do want it (`which` = the questions that mail answers), or a person worked on the lead since. */
export async function withdrawProposals(client: Client, tenantId: number, leadId: number, which: Prisma.LeadProposalWhereInput = {}): Promise<void> {
  await client.leadProposal.updateMany({
    where: { AND: [{ tenantId, leadId, status: "pending" }, which] }, data: { status: "superseded" },
  });
}

export const openPending = (tenantId: number) =>
  ({ tenantId, status: "pending", lead: { outcome: "open", convertedDealId: null } }) satisfies Prisma.LeadProposalWhereInput;

export async function pendingProposal(tenantId: number, leadId: number) {
  return db.leadProposal.findFirst({
    where: { ...openPending(tenantId), leadId }, orderBy: { id: "desc" },
    select: { id: true, reason: true, proposedBy: true, note: true, createdAt: true },
  });
}
