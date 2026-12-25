"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { Prisma } from "@prisma/client";
import {
  TRIGGER_TYPES, ACTION_TYPES, isCampaignTrigger, OUTBOUND_ACTION_TYPES,
  type TriggerType, type ActionType,
} from "@/lib/automations/types";
import { getLeadStatuses } from "@/lib/leads/queries";
import { getActor, requirePermission } from "@/lib/actor";
import { resolveDemoHost } from "@/lib/booking/queries";
import { CALL_OUTCOME_KEYS } from "@/lib/campaigns/rules";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

// Fail CLOSED on malformed JSON: an unparseable triggerConfig/conditions must
// abort the write, never silently fall back to a broad (filter-less) rule.
// Empty/absent input is legitimately "no value" → ok with null.
function parseJson<T>(raw: FormDataEntryValue | null): { ok: true; value: T | null } | { ok: false } {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(raw) as T };
  } catch {
    return { ok: false };
  }
}

interface RuleInput {
  name: string;
  triggerType: TriggerType;
  actionType: ActionType;
  triggerConfig: Record<string, unknown> | null;
  conditions: unknown[] | null;
  actionConfig: Record<string, unknown>;
}

// Validate + normalise the shared rule payload used by create and update.
async function parseRuleForm(formData: FormData): Promise<RuleInput | { error: string }> {
  const tenantId = await currentTenantId();
  const name = (formData.get("name") as string)?.trim();
  const triggerType = formData.get("triggerType") as string;
  const actionType = (formData.get("actionType") as string) || "create_task";

  if (!name) return { error: "Name is required" };
  if (!TRIGGER_TYPES.includes(triggerType as TriggerType)) return { error: "Unknown trigger type" };
  if (!ACTION_TYPES.includes(actionType as ActionType)) return { error: "Unknown action type" };

  const actionParsed = parseJson<Record<string, unknown>>(formData.get("actionConfig"));
  if (!actionParsed.ok) return { error: "Invalid actionConfig JSON" };
  const actionConfig = actionParsed.value;
  if (!actionConfig || typeof actionConfig !== "object") {
    return { error: "Invalid actionConfig" };
  }
  if (actionType === "send_email") {
    if (typeof actionConfig.subjectTemplate !== "string" || !actionConfig.subjectTemplate.trim()) {
      return { error: "Email subject is required" };
    }
    if (typeof actionConfig.bodyTemplate !== "string" || !actionConfig.bodyTemplate.trim()) {
      return { error: "Email body is required" };
    }
  } else if (actionType === "change_lead_status") {
    if (typeof actionConfig.toStatus !== "string" || !actionConfig.toStatus.trim()) {
      return { error: "Target stage is required" };
    }
    // Resolve the reference in THIS tenant before persisting. A dangling key is
    // saved happily but then fails inside changeLeadStatus on every single run —
    // the engine swallows that error, so the rule retries forever, silently.
    const statuses = await getLeadStatuses(tenantId);
    const toStatus = actionConfig.toStatus.trim();
    if (!statuses.some((st) => st.key === toStatus)) {
      return { error: "Unknown target stage" };
    }
    // Won creates a real Deal (W2): a human decides that, never an unattended rule.
    if (toStatus === "won") return { error: "Automations cannot move a lead to Won" };
    actionConfig.toStatus = toStatus;
  } else if (actionType === "assign_lead") {
    if (!Number.isInteger(Number(actionConfig.assignedToId)) || Number(actionConfig.assignedToId) <= 0) {
      return { error: "Owner is required" };
    }
    const assignedToId = Number(actionConfig.assignedToId);
    const user = await db.user.findFirst({ where: { id: assignedToId, ...worksInTenant(tenantId) }, select: { id: true } });
    if (!user) return { error: "Unknown owner" };
    actionConfig.assignedToId = assignedToId;
  } else if (actionType === "add_note") {
    const text = typeof actionConfig.textTemplate === "string" ? actionConfig.textTemplate.trim() : "";
    if (!text) return { error: "Note text is required" };
    actionConfig.textTemplate = text.slice(0, 2000);
  } else if (actionType === "webhook_out") {
    // HTTPS only: the payload carries CRM identifiers, and webhook_out sends no
    // auth header by design — the secret lives IN the URL, so cleartext leaks it.
    // Trim and store the normalised value; an untrimmed URL passed here but then
    // failed the engine's regex, and the rule silently never fired.
    const url = typeof actionConfig.url === "string" ? actionConfig.url.trim() : "";
    if (!/^https:\/\//i.test(url)) {
      return { error: "A valid https webhook URL is required" };
    }
    actionConfig.url = url;
  } else {
    if (typeof actionConfig.titleTemplate !== "string" || !actionConfig.titleTemplate.trim()) {
      return { error: "Task title is required" };
    }
    if (actionConfig.dueInDays != null) {
      const n = Number(actionConfig.dueInDays);
      if (!Number.isFinite(n) || n < 0) return { error: "Invalid due time (days)" };
    }
    if (actionConfig.dueInMinutes != null) {
      const m = Number(actionConfig.dueInMinutes);
      if (!Number.isInteger(m) || m < 1) return { error: "Invalid due time (minutes)" };
    }
    if (actionConfig.assignedToId != null) {
      const uid = Number(actionConfig.assignedToId);
      if (!Number.isInteger(uid) || uid <= 0) return { error: "Invalid owner" };
      const u = await db.user.findFirst({ where: { id: uid, ...worksInTenant(tenantId) }, select: { id: true } });
      if (!u) return { error: "Unknown owner" };
      actionConfig.assignedToId = uid;
    }
  }

  const condParsed = parseJson<unknown[]>(formData.get("conditions"));
  if (!condParsed.ok) return { error: "Invalid conditions JSON" };
  const conditions =
    Array.isArray(condParsed.value) && condParsed.value.length > 0 ? condParsed.value : null;

  const trigParsed = parseJson<Record<string, unknown>>(formData.get("triggerConfig"));
  if (!trigParsed.ok) return { error: "Invalid trigger JSON" };
  if (triggerType === "lead_idle" || triggerType === "deal_idle_in_stage") {
    const d = Number(trigParsed.value?.idleDays);
    if (!Number.isFinite(d) || d <= 0) return { error: "Idle days must be at least 1" };
  }
  const triggerConfig =
    trigParsed.value && typeof trigParsed.value === "object" &&
    Object.keys(trigParsed.value).length > 0 ? trigParsed.value : null;
  if (isCampaignTrigger(triggerType)) {
    // A campaign rule is scoped to one campaign of this tenant (item 5).
    const campaignId = Number(triggerConfig?.campaignId);
    if (!Number.isInteger(campaignId) || campaignId <= 0) return { error: "A campaign rule needs a campaign" };
    const c = await db.campaign.findFirst({ where: { id: campaignId, tenantId }, select: { id: true, outboundAutomations: true } });
    if (!c) return { error: "Unknown campaign" };
    // Outbound only while Áron's switch is on; the engine skips it too when the switch is off later.
    if (OUTBOUND_ACTION_TYPES.includes(actionType)) {
      if (!c.outboundAutomations) return { error: "Outbound actions only in a campaign with outbound automations on" };
      // The switch is Áron's; so is what goes out under it: rule content is not in the approval hash (Vanda #193-2).
      const { userId } = await getActor(tenantId);
      if (userId == null || userId !== (await resolveDemoHost(tenantId, "aron"))) return { error: "Only Áron can save an outbound campaign rule" };
    }
    if (triggerType === "campaign_member_replied" && triggerConfig?.outcome != null && triggerConfig.outcome !== "") {
      if (triggerConfig.outcome !== "reply_positive" && triggerConfig.outcome !== "reply_negative") return { error: "Unknown reply type" };
    }
    if (triggerType === "campaign_call_outcome" && triggerConfig?.outcome != null && triggerConfig.outcome !== "") {
      if (!CALL_OUTCOME_KEYS.includes(triggerConfig.outcome as never) || triggerConfig.outcome === "note_only") return { error: "Unknown call outcome" };
    }
    triggerConfig!.campaignId = campaignId;
  } else if (actionType === "add_note") {
    return { error: "The note action is only for campaign rules" };
  }

  return {
    name,
    triggerType: triggerType as TriggerType,
    actionType: actionType as ActionType,
    triggerConfig,
    conditions,
    actionConfig,
  };
}

export async function createAutomation(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const parsed = await parseRuleForm(formData);
  if ("error" in parsed) return parsed;

  const rule = await db.automationRule.create({
    data: {
      tenantId,
      name: parsed.name,
      isActive: true,
      triggerType: parsed.triggerType,
      triggerConfig: parsed.triggerConfig === null ? Prisma.JsonNull : (parsed.triggerConfig as Prisma.InputJsonValue),
      conditions: parsed.conditions === null ? Prisma.JsonNull : (parsed.conditions as Prisma.InputJsonValue),
      actionType: parsed.actionType,
      actionConfig: parsed.actionConfig as Prisma.InputJsonValue,
    },
    select: { id: true },
  });

  audit("automation_rule", rule.id, "create", null, {
    name: parsed.name, triggerType: parsed.triggerType, actionType: parsed.actionType,
  });
  revalidatePath("/automations");
  return { success: true };
}

export async function updateAutomation(id: number, formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const parsed = await parseRuleForm(formData);
  if ("error" in parsed) return parsed;

  const before = await db.automationRule.findFirst({
    where: { id, tenantId },
    select: { name: true, triggerType: true },
  });
  if (!before) return { error: "Rule not found" };

  await db.automationRule.updateMany({
    where: { id, tenantId },
    data: {
      name: parsed.name,
      triggerType: parsed.triggerType,
      triggerConfig: parsed.triggerConfig === null ? Prisma.JsonNull : (parsed.triggerConfig as Prisma.InputJsonValue),
      conditions: parsed.conditions === null ? Prisma.JsonNull : (parsed.conditions as Prisma.InputJsonValue),
      actionType: parsed.actionType,
      actionConfig: parsed.actionConfig as Prisma.InputJsonValue,
    },
  });

  audit("automation_rule", id, "update",
    { name: before.name, triggerType: before.triggerType },
    { name: parsed.name, triggerType: parsed.triggerType },
  );
  revalidatePath("/automations");
  return { success: true };
}

export async function toggleAutomation(id: number, isActive: boolean) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const before = await db.automationRule.findFirst({
    where: { id, tenantId },
    select: { isActive: true },
  });
  if (!before) return { error: "Rule not found" };

  await db.automationRule.updateMany({
    where: { id, tenantId },
    data: { isActive },
  });
  audit("automation_rule", id, "update", { isActive: before.isActive }, { isActive });
  revalidatePath("/automations");
  return { success: true };
}

export async function deleteAutomation(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };
  const before = await db.automationRule.findFirst({
    where: { id, tenantId },
    select: { name: true, triggerType: true },
  });
  if (!before) return { error: "Rule not found" };

  await db.automationRule.deleteMany({ where: { id, tenantId } });
  audit("automation_rule", id, "delete", { name: before.name, triggerType: before.triggerType }, null);
  revalidatePath("/automations");
  return { success: true };
}
