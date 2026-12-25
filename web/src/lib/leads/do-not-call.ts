import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { openPending } from "./proposals";
import { findHeldReplies, heldReplies, type HeldReply } from "./reply-check";

// The one answer to "who must not be called or written to yet": a reply nobody checked, or a "no" nobody answered.

type Client = Parameters<typeof findHeldReplies>[0] & Pick<Prisma.TransactionClient, "leadProposal">;
/** `proposalId`: the question is "close it?"; null: the question is "is it a lead?". */
export interface OpenCheck { id: number; assignedToId: number | null; proposalId: number | null; note?: string | null }

async function withProposals(client: Client, tenantId: number, held: HeldReply[]): Promise<OpenCheck[]> {
  const out = new Map<number, OpenCheck>();
  const asked = await client.leadProposal.findMany({
    where: openPending(tenantId), orderBy: { id: "asc" }, select: { id: true, leadId: true, note: true, lead: { select: { assignedToId: true } } },
  });
  for (const p of asked) {
    // The leads are a second query: one deleted in between comes back as null, whatever the type says.
    const lead = p.lead as typeof p.lead | null;
    if (lead) out.set(p.leadId, { id: p.leadId, assignedToId: lead.assignedToId, proposalId: p.id, note: p.note });
  }
  // "Is it a lead?" comes first: it answers both.
  for (const h of held) out.set(h.id, { id: h.id, assignedToId: h.assignedToId, proposalId: null });
  return [...out.values()];
}

/** For a job: not cached. */
export const findDoNotCall = async (tenantId: number, client: Client = db): Promise<number[]> =>
  (await withProposals(client, tenantId, await findHeldReplies(client, tenantId))).map((c) => c.id);

/** The same for lists of companies (campaigns): one such lead keeps the whole company off. */
export async function findDoNotCallCompanies(tenantId: number, client: Client = db): Promise<Set<number>> {
  const ids = await findDoNotCall(tenantId, client);
  if (ids.length === 0) return new Set();
  const leads = await client.lead.findMany({ where: { tenantId, id: { in: ids }, companyId: { not: null } }, select: { companyId: true } });
  return new Set(leads.map((l) => l.companyId!));
}

/** One read per page render, however many lists on it ask. */
export const openChecks = cache(async (tenantId: number) => withProposals(db, tenantId, await heldReplies(tenantId)));
export const doNotCallIds = async (tenantId: number): Promise<number[]> => (await openChecks(tenantId)).map((c) => c.id);
