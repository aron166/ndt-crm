import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { LostReason } from "./lifecycle";

// An integration may read a "no" in a mail or a call, but only a person closes a lead (Áron, 2026-12-22).
// Answering one is decide-proposal.ts; while one waits, nobody is to call the lead (do-not-call.ts).

type Client = Pick<Prisma.TransactionClient, "leadProposal">;
/** An Explee mail on the timeline. */
export const mailCallId = (messageId: string | number) => `explee:${messageId}`;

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

/** proposed_by of a "no" somebody logged on the company (Hívások, Régi ügyfelek, a campaign call). */
export const CALL_LOGGED = "calls";

/**
 * "Nem érdekli" logged on a company closes its call tasks, so its open lead must ask to be closed, or it stays open with an
 * old date and nobody calls. A running order is not asked about: they may only want no more calls.
 */
export async function proposeLostAfterCall(client: Client, tenantId: number, lead: { id: number; status: string | null } | null, outcome: string, interactionId: number, note?: string | null): Promise<void> {
  if (outcome !== "not_interested" || !lead || lead.status === "ordered") return;
  await proposeLost({ tenantId, leadId: lead.id, reason: "no_need", by: CALL_LOGGED, signalId: `call~${interactionId}`, note }, client);
}

/** The question is out of date: they wrote that they do want it (`which` = the questions that mail answers), or a person worked on the lead since. */
export async function withdrawProposals(client: Client, tenantId: number, leadId: number, which: Prisma.LeadProposalWhereInput = {}): Promise<void> {
  await client.leadProposal.updateMany({
    where: { AND: [{ tenantId, leadId, status: "pending" }, which] }, data: { status: "superseded" },
  });
}

/** They wrote a yes at `at` (ms): every question from before it is over. A mail counts from when it was written, not from when we read it. */
export async function withdrawAnswered(tenantId: number, leadId: number, at: number, sameThread: string[]): Promise<void> {
  const open = await db.leadProposal.findMany({ where: { tenantId, leadId, status: "pending" }, select: { id: true, externalId: true, createdAt: true } });
  if (open.length === 0) return;
  const mails = await db.interaction.findMany({
    where: { tenantId, callId: { in: open.map((p) => mailCallId(p.externalId)) } }, select: { callId: true, occurredAt: true },
  });
  const written = new Map(mails.map((m) => [m.callId, m.occurredAt]));
  const over = open.filter((p) => sameThread.includes(p.externalId) || (written.get(mailCallId(p.externalId)) ?? p.createdAt).getTime() < at);
  await withdrawProposals(db, tenantId, leadId, { id: { in: over.map((p) => p.id) } });
}

export const openPending = (tenantId: number) =>
  ({ tenantId, status: "pending", lead: { outcome: "open", convertedDealId: null } }) satisfies Prisma.LeadProposalWhereInput;

export async function pendingProposal(tenantId: number, leadId: number) {
  return db.leadProposal.findFirst({
    where: { ...openPending(tenantId), leadId }, orderBy: { id: "desc" },
    select: { id: true, reason: true, proposedBy: true, note: true, createdAt: true },
  });
}
