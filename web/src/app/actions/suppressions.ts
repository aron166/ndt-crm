"use server";

import { resolveDraftRecipient } from "@/lib/outreach/recipient";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { parseSuppressionTarget } from "@/lib/suppression";
import { cancelQueuedDraftsFor } from "@/lib/suppression/cancel";
import { currentTenantId } from "@/lib/access/current";

const CHANNELS = ["email", "phone", "linkedin", "in_person"];

// Same gate as tasks.ts: message only, each action builds its own literal.
async function requireUser(): Promise<{ denied: string | null; userId: number | null }> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  return { denied: userId == null ? NOT_A_CRM_USER : null, userId };
}

// Add-only by spec: there is deliberately no edit or delete action.
export async function addSuppression(formData: FormData) {
  const tenantId = await currentTenantId();
  const { denied, userId } = await requireUser();
  if (denied) return { error: denied };

  const target = ((formData.get("target") as string) || "").trim();
  const parsed = parseSuppressionTarget(target);
  if (!parsed) return { error: "Invalid email address." };
  const email = "email" in parsed ? parsed.email : null;
  const domain = "domain" in parsed ? parsed.domain : null;

  const requestedRaw = ((formData.get("requestedAt") as string) || "").trim();
  const requestedAt = new Date(`${requestedRaw}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedRaw) || Number.isNaN(requestedAt.getTime())) {
    return { error: "Enter the date of the request." };
  }
  if (requestedRaw > new Date().toISOString().slice(0, 10)) {
    return { error: "The request date cannot be in the future." };
  }

  const channelRaw = ((formData.get("channel") as string) || "").trim();
  if (channelRaw && !CHANNELS.includes(channelRaw)) return { error: "Invalid channel." };
  const channel = channelRaw || null;

  const source = ((formData.get("source") as string) || "").trim() || null;
  if (source && source.length > 200) return { error: "The source can be at most 200 characters." };
  const note = ((formData.get("note") as string) || "").trim() || null;
  if (note && note.length > 1000) return { error: "The note can be at most 1000 characters." };

  let row;
  try {
    row = await db.suppression.create({
      data: { tenantId, email, domain, requestedAt, channel, source, note, createdById: userId },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { error: "This address or domain is already on the suppression list." };
    throw e;
  }

  await audit("suppression", row.id, "create", null, { email, domain, requestedAt, channel, source });

  // Queued drafts to the new entry must not go out: cancel them now.
  const cancelled = await cancelQueuedDraftsFor(tenantId, { email, domain }, { actor: "user" });

  revalidatePath("/settings/suppressions");
  return { success: true as const, cancelled };
}
