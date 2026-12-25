"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/actor";
import { expleeClient, getExpleeCreds } from "@/lib/integrations/explee";
import { en } from "@/lib/en";
import { syncExplee } from "@/lib/leads/explee-sync";
import { reportError } from "@/lib/report-error";
import { currentTenantId } from "@/lib/access/current";

/** Teszt: one read (campaign list) with the stored key. */
export async function testExpleeConnection() {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const creds = await getExpleeCreds(tenantId);
  if (!creds) return { error: "No saved Explee API key or project ID." };
  try {
    const r = await expleeClient(creds.apiKey).get<{ campaigns: unknown[] }>("/autogtm/campaigns", { project_id: creds.projectId });
    return { success: true as const, text: `Connection works. Campaigns in the project: ${r.campaigns?.length ?? 0}.` };
  } catch (err) {
    reportError("explee.test", err);
    return { error: "Explee refused the request: check the key and the project ID." };
  }
}

/** Explee szinkron button. Admin only: it writes leads for the whole tenant. */
export async function runExpleeSync() {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  try {
    const r = await syncExplee(tenantId, fetch, true);
    if ("error" in r) return { error: en(r.error) };
    revalidatePath("/leads");
    return {
      success: true as const,
      text: `${r.created} new, ${r.updated} updated` + (r.errors ? `, errors: ${r.errors} (the next run retries)` : "")
        + (r.left ? `, ${r.left} left (the next run continues)` : ""),
    };
  } catch (err) {
    reportError("explee.sync", err);
    return { error: "Sync failed, try again later." };
  }
}
