"use server";

import { revalidatePath } from "next/cache";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { scheduleCallback, type CallbackInput } from "@/lib/leads/callback";
import { disconnectCalendar } from "@/lib/integrations/google-calendar";
import { currentTenantId } from "@/lib/access/current";

/** Visszahívás on the lead page. Returns ids and a soft warning only, never a token. */
export async function scheduleLeadCallback(leadId: number, input: CallbackInput) {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };
  if (!Number.isInteger(leadId)) return { error: "Lead not found" };
  const r = await scheduleCallback(tenantId, leadId, input, fetch, userId);
  if ("error" in r) return { error: r.error };
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { success: true as const, taskId: r.taskId, warning: r.warning };
}

/** Bontás: drops the signed-in user's own calendar link (and revokes it at Google). */
export async function disconnectMyCalendar() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return { error: NOT_A_CRM_USER };
  await disconnectCalendar(tenantId, userId);
  revalidatePath("/settings");
  return { success: true as const };
}
