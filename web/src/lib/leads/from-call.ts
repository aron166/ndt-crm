import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/report-error";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { findOpenLead } from "@/lib/campaigns/service";
import { entryTasks } from "./lifecycle";
import { LIFECYCLE_TASK_TAG } from "./service";

/**
 * A company we know has work: its open lead, or a new one with the company, contact and person already on it.
 * It starts in "qualified" like a campaign call that ended in "Kéri / akarja", with that stage's own task (the
 * offer, next working day) as the next step. Never sends anything: send_email and webhook_out rules are skipped, as in createLead.
 * The caller has checked that the company and contact belong to the tenant.
 */
export async function openLeadForKnownCompany(
  ctx: { tenantId: number; userId: number },
  who: { companyId: number; companyName: string; contactId: number | null; personId: number | null },
  now: Date = new Date(),
): Promise<{ leadId: number; created: boolean }> {
  const { tenantId, userId } = ctx;
  const [first] = entryTasks("qualified", "call_qualified", now);
  const res = await db.$transaction(async (tx) => {
    // One open lead per company: a double tap or a campaign promotion at the same moment finds this one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${who.companyId}::bigint)`;
    const open = await findOpenLead(tx, tenantId, who.companyId);
    if (open) return { leadId: open.id, created: false };
    const lead = await tx.lead.create({
      data: {
        tenantId, companyId: who.companyId, contactId: who.contactId, assignedToId: userId,
        source: "telefon", sourceApp: "ndt-crm", channel: "manual", status: "qualified",
        subject: "Régi ügyfél, új munka", // PROPOSAL copy
        receivedDate: now, statusEnteredAt: now, nextAction: first.title, nextDue: first.dueDate,
      },
      select: { id: true },
    });
    await tx.leadStatusHistory.create({
      data: { tenantId, leadId: lead.id, fromStatus: null, toStatus: "qualified", event: "lead_created", actorUserId: userId, at: now },
    });
    await tx.task.create({
      data: {
        tenantId, leadId: lead.id, companyId: who.companyId, personId: who.personId, assignedToId: userId,
        title: `${first.title}: ${who.companyName}`, type: first.type, category: "revenue_generating",
        status: "created", dueDate: first.dueDate, setMembership: [LIFECYCLE_TASK_TAG],
      },
    });
    return { leadId: lead.id, created: true };
  });
  if (!res.created) return res;
  await audit("lead", res.leadId, "create", null, { companyId: who.companyId, contactId: who.contactId, status: "qualified", assignedToId: userId, source: "telefon" });
  await runAutomations({
    type: "lead_created", tenantId, leadId: res.leadId, companyId: who.companyId, personId: who.personId,
    companyName: who.companyName, skipActionTypes: OUTBOUND_ACTION_TYPES,
    fields: {
      company: who.companyName, source: "telefon", channel: "manual", campaign: null,
      serviceInterest: null, message: null, sourceApp: "ndt-crm", tier: null,
    },
  }).catch((err) => reportError("leads.openLeadForKnownCompany.automations", err, { leadId: res.leadId }));
  return res;
}
