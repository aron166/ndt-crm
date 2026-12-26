import { db } from "@/lib/db";
import { familyFirst } from "@/lib/utils";
import { asActor, SYSTEM } from "./actor-stamp";
import { setNextCall } from "./next-call";
import { withdrawProposals } from "./proposals";
import { audit } from "@/lib/audit";
import { resolveDemoHost } from "@/lib/booking/queries";
import { atBudapest, budapestParts } from "./lifecycle";
import { leadPhone } from "./lead-phone";
import { LIFECYCLE_TASK_TAG } from "./service";
import { appBaseUrl, syncCallbackEvent, CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

// Visszahívás (Áron 2026-12-15): one open callback task per lead, carrying everything the
// caller needs; the Google event (if the assignee connected a calendar) follows the task.

export interface CallbackInput { date: string; time: string; note?: string }
// The Hungarian texts below are stored on the task and the lead; errors are on screen.
const OPEN = ["created", "in_progress"];

export async function scheduleCallback(
  tenantId: number, leadId: number, input: CallbackInput, fetchImpl: typeof fetch = fetch,
  scheduledById: number | null = null,
): Promise<{ taskId: number; warning: string | null } | { error: string }> {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.date ?? "");
  const tm = /^(\d{2}):(\d{2})$/.exec(input.time ?? "");
  if (!dm || !tm) return { error: "Enter a date and time." };
  const due = atBudapest(+dm[1], +dm[2], +dm[3], +tm[1], +tm[2]);
  // Date.UTC rolls 02-31 into March: the round trip must give back exactly what was typed.
  const back = Number.isNaN(due.getTime()) ? null : budapestParts(due);
  if (!back || back.y !== +dm[1] || back.m !== +dm[2] || back.d !== +dm[3] || back.h !== +tm[1] || back.min !== +tm[2]) {
    return { error: "Invalid time." };
  }
  if (due.getTime() <= Date.now()) return { error: "The call time must be in the future." };
  const note = (input.note ?? "").trim().slice(0, 2000);

  const lead = withMain(await db.lead.findFirst({
    where: { id: leadId, tenantId },
    select: {
      id: true, companyId: true, assignedToId: true, serviceInterest: true, message: true, customFields: true, sourceApp: true,
      company: { select: { name: true } },
      people: MAIN_PERSON, contact: { select: { personId: true, phone: true, email: true, person: { select: { firstName: true, lastName: true, phone: true } } } },
    },
  }));
  if (!lead) return { error: "Lead not found" };
  const last = await db.interaction.findFirst({
    where: { tenantId, leadId }, orderBy: { occurredAt: "desc" }, select: { notes: true, occurredAt: true, type: true },
  });

  const p = lead.contact?.person;
  const who = familyFirst(p);
  const company = lead.company?.name ?? null;
  const phone = leadPhone(lead);
  const asked = lead.serviceInterest ?? lead.message
    ?? ((lead.customFields as { explee?: { whyHot?: string | null } } | null)?.explee?.whyHot ?? null);
  const description = [
    who && `Kontakt: ${who}`,
    company && `Cég: ${company}`,
    phone && `Telefon: ${phone}`,
    asked && `Mit kért: ${asked.slice(0, 500)}`,
    last?.notes && `Utolsó interakció (${last.occurredAt.toISOString().slice(0, 10)}): ${last.notes.slice(0, 500)}`,
    note && `Megjegyzés: ${note}`,
    `Lead: ${appBaseUrl()}/leads/${lead.id}`,
  ].filter(Boolean).join("\n");
  const title = `Ütemezett hívás: ${[who, company].filter(Boolean).join(", ") || `Lead #${lead.id}`}`;
  const assignedToId = lead.assignedToId ?? (await resolveDemoHost(tenantId, "peter"));

  // One open callback per lead: a second one reschedules the first (no duplicate tasks).
  const open = await db.task.findFirst({
    where: { tenantId, leadId, status: { in: OPEN }, setMembership: { has: CALLBACK_TAG } },
    select: { id: true },
  });
  let taskId: number;
  if (open) {
    taskId = open.id;
    await db.task.updateMany({ where: { id: taskId, tenantId }, data: { title, description, dueDate: due, assignedToId } });
    audit("task", taskId, "update", null, { dueDate: due.toISOString(), callback: true }, { tenantId });
  } else {
    const t = await db.task.create({
      data: {
        tenantId, leadId, companyId: lead.companyId, personId: lead.contact?.personId ?? null, assignedToId,
        title, description, type: "call", category: "revenue_generating", status: "created", dueDate: due,
        setMembership: [CALLBACK_TAG],
      },
      select: { id: true },
    });
    taskId = t.id;
    audit("task", taskId, "create", null, { title, leadId, dueDate: due.toISOString(), callback: true }, { tenantId });
  }

  // The asked-for date replaces the automatic first-call deadline (Áron 12-15: a lead who wrote
  // "call me in January" still showed "Első hívás (SLA)"): cancel that task, point the lead at the date.
  await db.task.updateMany({
    where: { tenantId, leadId, type: "call", status: { in: OPEN }, setMembership: { has: LIFECYCLE_TASK_TAG } }, // calls only: an offer or an invoice is still owed
    data: { status: "cancelled" },
  });
  await asActor(scheduledById != null ? { userId: scheduledById } : SYSTEM, async (tx) => {
    await withdrawProposals(tx, tenantId, leadId); // they agreed a call: an older "close it?" is over
    await setNextCall(tx, tenantId, leadId, "Ütemezett hívás", due);
  });

  const ev = await syncCallbackEvent(tenantId, taskId, fetchImpl, scheduledById);
  return { taskId, warning: "warning" in ev ? ev.warning : null };
}
