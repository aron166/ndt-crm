import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/report-error";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { findOpenLead } from "@/lib/campaigns/service";
import { salesRules } from "@/lib/sales-setup";
import { entryTasks } from "./lifecycle";
import { openLead } from "./open-lead";
import { LIFECYCLE_TASK_TAG, writeLeadTransition } from "./service";

/**
 * A company we know has work: the open lead of the person who said so (or one with nobody on it), or a new one with the company, contact and person already on it.
 * An open lead that had not got to an offer yet moves to "qualified"; one already further on keeps its stage and
 * next step and gets the offer as a task. A new lead starts in "qualified" like a campaign call that ended in "Kéri / akarja", with that stage's own task (the
 * offer, next working day) as the next step. Never sends anything: send_email and webhook_out rules are skipped, as in createLead.
 * The caller has checked that the company and contact belong to the tenant.
 */
export async function openLeadForKnownCompany(
  ctx: { tenantId: number; userId: number },
  who: { companyId: number; companyName: string; contactId: number | null; personId: number | null },
  now: Date = new Date(),
): Promise<{ leadId: number; created: boolean }> {
  const { tenantId, userId } = ctx;
  const [first] = entryTasks("qualified", "call_qualified", now, { rules: await salesRules(tenantId) });
  const res = await db.$transaction(async (tx) => {
    // One open lead per person: a double tap or a campaign promotion at the same moment finds this one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${who.companyId}::bigint)`;
    const open = await findOpenLead(tx, tenantId, who.companyId, who.personId);
    if (open) {
      const lead = await tx.lead.findUniqueOrThrow({ where: { id: open.id }, select: { status: true, assignedToId: true, nextDue: true } });
      const ownerId = lead.assignedToId ?? userId;
      const next = { nextAction: first.title, nextDue: first.dueDate };
      const early = lead.status == null || ["new", "contacting", "recall"].includes(lead.status);
      if (early) {
        await writeLeadTransition(tx, {
          leadId: open.id, tenantId, fromStatus: lead.status, now, actorUserId: userId,
          transition: { from: lead.status ?? "new", event: "call_qualified", to: "qualified", action: null },
          plan: { self: false, data: { status: "qualified", statusEnteredAt: now, assignedToId: ownerId, ...next }, tasks: [first] },
          companyId: who.companyId, personId: who.personId, who: who.companyName,
        });
        return { leadId: open.id, created: false, from: lead.status };
      }
      const offer = await tx.task.findFirst({
        where: { tenantId, leadId: open.id, status: { in: ["created", "not_started", "in_progress"] }, title: { startsWith: first.title } }, select: { id: true },
      });
      if (!offer) {
        await tx.task.create({
          data: {
            tenantId, leadId: open.id, companyId: who.companyId, personId: who.personId, assignedToId: ownerId,
            title: `${first.title}: ${who.companyName}`, type: first.type, category: "revenue_generating", status: "created", dueDate: first.dueDate,
            // Tagged only in "qualified": elsewhere the next stage move would cancel an offer that is still owed.
            setMembership: lead.status === "qualified" ? [LIFECYCLE_TASK_TAG] : [],
          },
        });
      }
      if (lead.status === "qualified" || lead.nextDue == null) {
        await tx.lead.updateMany({ where: { id: open.id, tenantId }, data: { assignedToId: ownerId, ...next } });
      }
      return { leadId: open.id, created: false };
    }
    const lead = await openLead(tx, {
      tenantId, companyId: who.companyId, contactId: who.contactId, assignedToId: userId,
      source: "telefon", sourceApp: "ndt-crm", channel: "manual", status: "qualified",
      subject: "Régi ügyfél, új munka", // PROPOSAL copy
      receivedDate: now, statusEnteredAt: now, nextAction: first.title, nextDue: first.dueDate,
    }, { userId });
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
  if (!res.created) {
    if ("from" in res) await audit("lead", res.leadId, "update", { status: res.from }, { status: "qualified", event: "call_qualified", nextAction: first.title }, { tenantId });
    return { leadId: res.leadId, created: false };
  }
  await audit("lead", res.leadId, "create", null, { companyId: who.companyId, contactId: who.contactId, status: "qualified", assignedToId: userId, source: "telefon" }, { tenantId });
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
