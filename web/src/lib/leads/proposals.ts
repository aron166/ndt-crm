import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { LostReason } from "./lifecycle";

// An integration may read a "no" in a mail or a call, but only a person closes a lead (Áron, 2026-12-22).
// Answering one is decide-proposal.ts; while one waits, nobody is to call the lead (do-not-call.ts).

type Client = Pick<Prisma.TransactionClient, "leadProposal">;

/** Same signal again (sent twice, or after a person said no to it): nothing new. */
export async function proposeLost(
  p: { tenantId: number; leadId: number; reason: LostReason; by: string; signalId: string; note?: string | null }, client: Client = db,
): Promise<boolean> {
  const { count } = await client.leadProposal.createMany({
    data: [{ tenantId: p.tenantId, leadId: p.leadId, toStatus: "lost", reason: p.reason, proposedBy: p.by, externalId: p.signalId, note: p.note?.trim().slice(0, 500) || null }],
    skipDuplicates: true,
  });
  return count > 0;
}

/** proposed_by of a "no" somebody logged on the company (Hívások, Régi ügyfelek, a campaign call). */
export const CALL_LOGGED = "calls";

/**
 * "Nem érdekli" logged on a company closes its call tasks, so its open lead must ask to be closed, or it stays open with an
 * old date and nobody calls.
 */
export async function proposeLostAfterCall(client: Client, tenantId: number, lead: { id: number } | null, outcome: string, interactionId: number, note?: string | null): Promise<void> {
  if (outcome !== "not_interested" || !lead) return;
  await proposeLost({ tenantId, leadId: lead.id, reason: "no_need", by: CALL_LOGGED, signalId: `call~${interactionId}`, note }, client);
}

/** The question is out of date: a person worked on the lead since (`which` narrows it to some of the questions). */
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
