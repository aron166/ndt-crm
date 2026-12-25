"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentTenantId } from "@/lib/access/current";
import { userLeadCtx } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { openOpportunity, type OpenOpportunity } from "@/lib/opportunities/open";
import { removePerson, setMain, setPersonRoles } from "@/lib/opportunities/people";
import { cleanRoles } from "@/lib/opportunities/roles";

const whole = (...ids: unknown[]) => ids.every((n) => Number.isInteger(n) && (n as number) > 0);
type Done = { success: true } | { error: string };
const refresh = (leadId: number) => { revalidatePath("/leads"); revalidatePath(`/leads/${leadId}`); };

export async function openOpportunityAction(input: OpenOpportunity): Promise<{ success: true; leadId: number } | { error: string }> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const res = await openOpportunity({ tenantId, userId: ctx.userId! }, input);
  if ("error" in res) return res;
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { success: true, leadId: res.leadId };
}

/** Adds the person or changes what they are in it. */
export async function setOpportunityPerson(leadId: number, personId: number, roles: string[]): Promise<Done> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!whole(leadId, personId) || !Array.isArray(roles)) return { error: "Invalid data" };
  const res = await setPersonRoles(ctx, leadId, personId, roles);
  if ("success" in res) refresh(leadId);
  return res;
}

export async function setMainContact(leadId: number, personId: number): Promise<Done> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!whole(leadId, personId)) return { error: "Invalid data" };
  const res = await setMain(ctx, leadId, personId);
  if ("success" in res) refresh(leadId);
  return res;
}

export async function removeOpportunityPerson(leadId: number, personId: number): Promise<Done> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!whole(leadId, personId)) return { error: "Invalid data" };
  const res = await removePerson(ctx, leadId, personId);
  if ("success" in res) refresh(leadId);
  return res;
}

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();
const newPersonSchema = z.object({ firstName: text(100), lastName: text(100), phone: text(60), email: text(200), title: text(120), roles: z.array(z.string()).max(10) });

/** Somebody we do not know yet: saved as a person, at the opportunity's company when it has one, and put on it. */
export async function addNewPersonToOpportunity(leadId: number, input: z.input<typeof newPersonSchema>): Promise<Done> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const parsed = newPersonSchema.safeParse(input);
  if (!whole(leadId) || !parsed.success) return { error: "Invalid data" };
  const { firstName, lastName, phone, email, title, roles } = parsed.data;
  if (!firstName && !lastName) return { error: "Name is required" };
  if (cleanRoles(roles).length === 0) return { error: "Choose what this person is in it" };
  const lead = await db.lead.findFirst({ where: { id: leadId, tenantId }, select: { companyId: true } });
  if (!lead) return { error: "Opportunity not found" };
  // Two people with one address are nearly always one person entered twice.
  if (email && (await db.person.findFirst({ where: { tenantId, deletedAt: null, email: { equals: email, mode: "insensitive" } }, select: { id: true } }))) {
    return { error: "Somebody with this email is in the CRM already: search for them instead" };
  }
  const person = await db.$transaction(async (tx) => {
    const p = await tx.person.create({ data: { tenantId, firstName: firstName ?? "", lastName: lastName ?? "", phone, email }, select: { id: true } });
    if (lead.companyId != null) await tx.contact.create({ data: { tenantId, personId: p.id, companyId: lead.companyId, role: title, isPrimary: false } });
    return p;
  });
  await audit("person", person.id, "create", null, { firstName, lastName, email, companyId: lead.companyId }, { tenantId });
  const res = await setPersonRoles(ctx, leadId, person.id, roles);
  if ("success" in res) refresh(leadId);
  return res;
}
