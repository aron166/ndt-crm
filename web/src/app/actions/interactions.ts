"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { validateInteractionInput } from "@/lib/interactions";
import { audit } from "@/lib/audit";
import { recomputeCloseness } from "@/lib/enrichment/recompute";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { findHeldReplies } from "@/lib/leads/reply-check";
import { currentTenantId } from "@/lib/access/current";
import { mainIs, NO_MAIN } from "@/lib/opportunities/main-contact";

/**
 * The open lead a call belongs to: the called person's only one, else the company's only one. When a person was named, a
 * colleague's lead is not theirs: only one with nobody on it will do. With several, nobody can tell which one was meant, so it
 * stays on the company or person. So does a call from before the lead came in, and one at a
 * company whose lead is a reply nobody checked yet: a call on that lead would end its waiting without giving it a next step.
 */
async function leadOfCall(tenantId: number, companyId: number | null, personId: number | null, at: Date): Promise<number | null> {
  const open = { tenantId, outcome: "open", convertedDealId: null, ...(companyId ? { companyId } : {}) };
  for (const where of [personId ? { ...open, ...mainIs(personId) } : null, companyId ? { ...open, ...(personId ? NO_MAIN : {}) } : null]) {
    if (!where) continue;
    const found = await db.lead.findMany({ where, select: { id: true, createdAt: true }, take: 2 });
    if (found.length === 0) continue;
    const [lead] = found;
    // The form saves whole minutes: a call logged in the minute the lead came in still counts.
    if (found.length > 1 || at.getTime() < Math.floor(lead.createdAt.getTime() / 60_000) * 60_000) return null;
    return (await findHeldReplies(db, tenantId, lead.id)).length > 0 ? null : lead.id;
  }
  return null;
}

export async function logInteraction(formData: FormData) {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };
  const type = formData.get("type") as string;
  const direction = (formData.get("direction") as string) || "outbound";
  const notes = formData.get("notes") as string;
  const outcome = (formData.get("outcome") as string) || "";
  const occurredAt = formData.get("occurredAt") as string;
  const companyIdStr = formData.get("companyId") as string | null;
  const personIdStr = formData.get("personId") as string | null;
  const campaignRaw = formData.get("campaign");

  const error = validateInteractionInput({ type, notes, occurredAt });
  if (error) return { error };

  const campaign = campaignRaw === null ? null : String(campaignRaw).trim() || null;
  if (campaign && campaign.length > 80) {
    return { error: "The campaign name can be at most 80 characters" };
  }

  const companyId = companyIdStr ? parseInt(companyIdStr, 10) : null;
  const personId = personIdStr ? parseInt(personIdStr, 10) : null;

  // A note written on an opportunity stays with it. A call finds its own: this form gives no result, so it must not end a wait.
  const on = type === "note" ? Number(formData.get("leadId")) || null : null;
  if (on && !(await db.lead.findFirst({ where: { id: on, tenantId }, select: { id: true } }))) return { error: "Opportunity not found" };
  const leadId = type === "call" ? await leadOfCall(tenantId, companyId, personId, new Date(occurredAt)) : on;
  const interaction = await db.interaction.create({
    data: {
      tenantId,
      type,
      direction,
      notes: notes.trim(),
      outcome: outcome.trim() || null,
      occurredAt: new Date(occurredAt),
      companyId,
      personId,
      leadId,
      userId,
      campaign,
    },
  });
  await audit("interaction", interaction.id, "create", null,
    { type, direction, companyId, personId, leadId, occurredAt });
  await recomputeCloseness({ tenantId, companyId, personId });

  if (companyId) {
    await db.company.updateMany({
      where: { id: companyId, tenantId },
      data: { lastInteractionDate: new Date(occurredAt), updatedAt: new Date() },
    });
    revalidatePath(`/companies/${companyId}`);
  }
  if (leadId) revalidatePath(`/leads/${leadId}`);
  if (personId) revalidatePath(`/persons/${personId}`);

  return { success: true };
}
