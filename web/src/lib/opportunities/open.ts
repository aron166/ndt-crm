import { z } from "zod";
import { audit } from "@/lib/audit";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { runAutomations } from "@/lib/automations/engine";
import { db } from "@/lib/db";
import { openLead } from "@/lib/leads/open-lead";
import { LIFECYCLE_TASK_TAG } from "@/lib/leads/service";
import { reportError } from "@/lib/report-error";
import { fullName } from "@/lib/utils";
import { writeMain } from "./people";

const id = z.number().int().positive();
export const openOpportunitySchema = z.object({
  title: z.string().trim().min(1, "Say what it is about").max(200),
  companyId: id.nullish(),
  personId: id.nullish(),
  /** What the main contact is in it. */
  role: z.enum(["asked", "decides"]).default("asked"),
  value: z.number().min(0, "The value is invalid").max(1e12, "The value is invalid").nullish(),
  nextAction: z.string().trim().min(1, "Say what the next step is").max(500),
  nextDue: z.coerce.date({ error: "Give the next step a date" }),
}).strict().refine((o) => o.companyId != null || o.personId != null, "An opportunity needs a person or a company");
export type OpenOpportunity = z.input<typeof openOpportunitySchema>;

/**
 * Opened by a person of ours from a company or a person we know: it starts in Working (we are in contact already), it is theirs,
 * and it has a next step with a date from the first minute. Never sends anything.
 */
export async function openOpportunity(ctx: { tenantId: number; userId: number }, input: OpenOpportunity, now: Date = new Date()): Promise<{ leadId: number } | { error: string }> {
  const parsed = openOpportunitySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const { title, role, value, nextAction, nextDue } = parsed.data;
  const { tenantId, userId } = ctx;
  if (nextDue.getTime() < now.getTime() - 24 * 3_600_000) return { error: "The next step is in the past" };
  const [company, person] = await Promise.all([
    parsed.data.companyId == null ? null : db.company.findFirst({ where: { id: parsed.data.companyId, tenantId, deletedAt: null }, select: { id: true, name: true } }),
    parsed.data.personId == null ? null : db.person.findFirst({ where: { id: parsed.data.personId, tenantId, deletedAt: null }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  if (parsed.data.companyId != null && !company) return { error: "Company not found" };
  if (parsed.data.personId != null && !person) return { error: "Person not found" };
  const who = company?.name ?? fullName(person!.firstName, person!.lastName);
  const status = "contacting";

  const lead = await db.$transaction(async (tx) => {
    const lead = await openLead(tx, {
      tenantId, companyId: company?.id ?? null, assignedToId: userId, source: "manual", sourceApp: "ndt-crm", channel: "manual", status,
      subject: title, estimatedValue: value ?? null, receivedDate: now, statusEnteredAt: now, nextAction, nextDue, buyerType: company ? "company" : "private",
    }, { userId }, { privatePersonId: person?.id });
    if (person) {
      await tx.opportunityPerson.create({ data: { tenantId, leadId: lead.id, personId: person.id, roles: [role] } });
      await writeMain(tx, tenantId, lead.id, company?.id ?? null, person.id);
    }
    await tx.leadStatusHistory.create({ data: { tenantId, leadId: lead.id, fromStatus: null, toStatus: status, event: "lead_created", actorUserId: userId, at: now } });
    await tx.task.create({
      data: {
        tenantId, leadId: lead.id, companyId: company?.id ?? null, personId: person?.id ?? null, assignedToId: userId,
        title: `${nextAction}: ${who}`, type: "call", category: "revenue_generating", status: "created", dueDate: nextDue, setMembership: [LIFECYCLE_TASK_TAG],
      },
    });
    return lead;
  });
  await audit("lead", lead.id, "create", null, { companyId: company?.id ?? null, personId: person?.id ?? null, status, assignedToId: userId, source: "manual" }, { tenantId });
  await runAutomations({
    type: "lead_created", tenantId, leadId: lead.id, companyId: company?.id ?? null, personId: person?.id ?? null, companyName: company?.name ?? null,
    skipActionTypes: OUTBOUND_ACTION_TYPES,
    fields: { company: company?.name ?? null, source: "manual", channel: "manual", campaign: null, serviceInterest: null, message: null, sourceApp: "ndt-crm", tier: null },
  }).catch((err) => reportError("opportunities.open.automations", err, { leadId: lead.id }));
  return { leadId: lead.id };
}
