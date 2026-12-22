import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { openPending } from "./proposals";
import { findHeldReplies, heldReplies, type HeldReply } from "./reply-check";

// The one answer to "who must not be called or written to yet": a reply nobody checked, or a "no" nobody answered.

type Client = Parameters<typeof findHeldReplies>[0] & Pick<Prisma.TransactionClient, "leadProposal">;
/** `proposalId`: the question is "close it?"; null: the question is "is it a lead?". */
export interface OpenCheck { id: number; assignedToId: number | null; proposalId: number | null }

async function withProposals(client: Client, tenantId: number, held: HeldReply[]): Promise<OpenCheck[]> {
  const out = new Map<number, OpenCheck>();
  const asked = await client.leadProposal.findMany({
    where: openPending(tenantId), orderBy: { id: "asc" }, select: { id: true, leadId: true, lead: { select: { assignedToId: true } } },
  });
  for (const p of asked) out.set(p.leadId, { id: p.leadId, assignedToId: p.lead.assignedToId, proposalId: p.id });
  // "Is it a lead?" comes first: it answers both.
  for (const h of held) out.set(h.id, { id: h.id, assignedToId: h.assignedToId, proposalId: null });
  return [...out.values()];
}

/** For a job: not cached. */
export const findDoNotCall = async (tenantId: number): Promise<number[]> =>
  (await withProposals(db, tenantId, await findHeldReplies(db, tenantId))).map((c) => c.id);

/** One read per page render, however many lists on it ask. */
export const openChecks = cache(async (tenantId: number) => withProposals(db, tenantId, await heldReplies(tenantId)));
export const doNotCallIds = async (tenantId: number): Promise<number[]> => (await openChecks(tenantId)).map((c) => c.id);
