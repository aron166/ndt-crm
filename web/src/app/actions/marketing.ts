"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { parseMetrics } from "@/lib/content/metrics";
import { currentTenantId } from "@/lib/access/current";

// Legacy marketing actions (pre content-approval). Approve / reject / back to
// edit are GONE — status now only changes through lib/content/service.ts
// (reviews, versions). What remains: edit (= a new version), and recording a
// manual publication of a LIVE item, which no longer changes its status.

async function requireUser(): Promise<{ userId: number } | { error: string }> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  return userId == null ? { error: NOT_A_CRM_USER } : { userId };
}

async function loadItem(id: number) {
  const tenantId = await currentTenantId();
  return db.contentItem.findFirst({
    where: { id, tenantId },
    select: {
      id: true, status: true, internal: true, title: true, body: true,
      currentVersionId: true, liveVersionId: true, publishedAt: true,
    },
  });
}

function revalidate(id: number) {
  revalidatePath("/marketing");
  revalidatePath(`/marketing/${id}`);
}

/**
 * Manual-publish flow (the "Copy" button): the operator copied the body and
 * posted it themselves; entering the URL marks it published in one step.
 * INTERNAL items are never postable — guarded here as the hard backstop behind
 * the hidden UI.
 */
export async function publishContent(id: number, externalUrl: string) {
  const me = await requireUser();
  if ("error" in me) return me;
  const item = await loadItem(id);
  if (!item) return { error: "Content not found" };
  if (item.internal) return { error: "Internal content cannot be published" };
  // Only dual-approved content may go out (spec §6).
  if (!item.liveVersionId) return { error: "Only live content (approved by both reviewers) can be published" };

  const url = externalUrl?.trim();
  if (!url) return { error: "The link to the post is required" };
  // Only http(s) — new URL() also accepts javascript:/data:, which would become
  // a stored XSS sink once rendered into an href.
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { error: "Invalid URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: "Only http or https links are allowed" };
  }

  const publishedAt = new Date();
  await db.contentItem.update({ where: { id }, data: { publishedAt, externalUrl: url } });
  audit("content_item", id, "update", { publishedAt: item.publishedAt }, { publishedAt, externalUrl: url });
  revalidate(id);
  return { success: true };
}

/** Manual metrics entry on a published item. */
export async function saveContentMetrics(
  id: number,
  input: Record<string, unknown>,
) {
  const me = await requireUser();
  if ("error" in me) return me;
  // The client is not trusted: known keys, whole non-negative numbers only.
  const metrics = parseMetrics(input && typeof input === "object" ? input : {});
  if ("error" in metrics) return metrics;
  const item = await loadItem(id);
  if (!item) return { error: "Content not found" };
  if (!item.publishedAt) return { error: "Metrics only on published content" };

  await db.contentItem.update({ where: { id }, data: { metrics } });
  audit("content_item", id, "update", null, { metrics });
  revalidate(id);
  return { success: true };
}
