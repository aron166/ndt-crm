"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { createCompany } from "@/app/actions/companies";
import { recomputeCloseness } from "@/lib/enrichment/recompute";
import { requireCrmUser } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

export async function addContact(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const personId  = parseInt(formData.get("personId") as string, 10);
  const companyId = parseInt(formData.get("companyId") as string, 10);
  const role      = (formData.get("role") as string)?.trim() || null;

  if (!personId || !companyId) return { error: "Person and company are required" };

  const existing = await db.contact.findFirst({
    where: { tenantId, personId, companyId, endedAt: null },
  });
  if (existing) return { error: "This contact already exists" };

  const contact = await db.contact.create({
    data: { tenantId, personId, companyId, role, isPrimary: false },
  });
  await audit("contact", contact.id, "create", null, { personId, companyId, role });

  revalidatePath(`/companies/${companyId}`);
  revalidatePath(`/persons/${personId}`);
  return { success: true };
}

export async function createPersonAndLink(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const companyId = parseInt(formData.get("companyId") as string, 10);
  const firstName = (formData.get("firstName") as string)?.trim();
  const lastName  = (formData.get("lastName")  as string)?.trim();
  const email     = (formData.get("email")  as string)?.trim() || null;
  const phone     = (formData.get("phone")  as string)?.trim() || null;
  const role      = (formData.get("role")   as string)?.trim() || null;

  if (!firstName && !lastName) return { error: "Name is required" };
  if (!companyId) return { error: "Company is required" };

  const person = await db.person.create({
    data: {
      tenantId,
      firstName: firstName || lastName || "?",
      lastName:  lastName  || firstName || "?",
      email: email ?? undefined,
      phone: phone ?? undefined,
    },
  });
  await audit("person", person.id, "create", null, { firstName: person.firstName, lastName: person.lastName, email, companyId });

  const contact = await db.contact.create({
    data: { tenantId, personId: person.id, companyId, role, isPrimary: false },
  });
  await audit("contact", contact.id, "create", null, { personId: person.id, companyId, role });

  revalidatePath(`/companies/${companyId}`);
  return { success: true, personId: person.id };
}

/**
 * Set / change a person's CURRENT employer (LinkedIn-style, history-preserving).
 *
 * The bug this fixes: you could only link a person to a company that already
 * existed in the DB, so when someone moved to a company we hadn't recorded yet
 * (e.g. Pikó András → NDT Global Kft.) there was no way to set the new workplace.
 *
 * Person ≠ Contact (decisions.md #1): the Person is permanent, each Contact is a
 * time-bounded employment. So a workplace change is: close the open Contact
 * (set endedAt) and open a new one — never overwrite. We also append an
 * interaction documenting the move (interactions are append-only, #2).
 *
 * Accepts EITHER an existing `companyId`, OR inline new-company fields
 * (`newCompanyName` [+ optional vat/city]) which create the company first.
 */
export async function setCurrentEmployer(formData: FormData) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const personId = parseInt(formData.get("personId") as string, 10);
  const role     = (formData.get("role") as string)?.trim() || null;
  const startedAtRaw = (formData.get("startedAt") as string)?.trim();
  const startedAt = startedAtRaw ? new Date(startedAtRaw) : new Date();
  if (startedAtRaw && Number.isNaN(startedAt.getTime())) {
    return { error: "Invalid start date" };
  }

  if (!personId) return { error: "Person is required" };

  const person = await db.person.findFirst({
    where: { id: personId, tenantId, deletedAt: null },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!person) return { error: "Person not found" };

  // Resolve the target company: an existing one, or create it inline.
  let companyId = parseInt(formData.get("companyId") as string, 10);
  let companyName: string;
  if (Number.isInteger(companyId) && companyId > 0) {
    const company = await db.company.findFirst({
      where: { id: companyId, tenantId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!company) return { error: "Company not found" };
    companyName = company.name;
  } else {
    const newCompanyName = (formData.get("newCompanyName") as string)?.trim();
    if (!newCompanyName) return { error: "Select a company or enter the new company name" };
    const res = await createCompany({
      name:      newCompanyName,
      vatNumber: (formData.get("newCompanyVat") as string)?.trim() || undefined,
      city:      (formData.get("newCompanyCity") as string)?.trim() || undefined,
    });
    if ("error" in res) return { error: res.error };
    companyId = res.id;
    companyName = newCompanyName;
  }

  // The person's current (open) employment, if any.
  const current = await db.contact.findFirst({
    where: { tenantId, personId, endedAt: null },
    include: { company: { select: { id: true, name: true } } },
  });
  if (current && current.companyId === companyId) {
    return { error: "This is already the current employer" };
  }
  // Reject a new start date earlier than the current job's start — that would
  // make the old employment end before it began (an illogical range).
  if (current?.startedAt && startedAt < current.startedAt) {
    return { error: "The new employment cannot start before the current one started" };
  }

  const note = current
    ? `Munkahelyváltás: ${current.company.name} → ${companyName}${role ? ` (${role})` : ""}`
    : `Munkahely rögzítve: ${companyName}${role ? ` (${role})` : ""}`;

  // Atomic switch: close the old employment + open the new one + log the move in
  // ONE transaction — never leave a person with a closed employer and no current
  // one if a write fails mid-flow. Audits (non-critical) run after commit.
  const contact = await db.$transaction(async (tx) => {
    if (current) {
      await tx.contact.update({ where: { id: current.id }, data: { endedAt: startedAt } });
    }
    const created = await tx.contact.create({
      data: { tenantId, personId, companyId, role, isPrimary: false, startedAt },
    });
    // Append-only interaction documenting the move (the relationship history).
    await tx.interaction.create({
      data: { tenantId, personId, companyId, type: "note", notes: note, occurredAt: startedAt },
    });
    return created;
  });
  await recomputeCloseness({ tenantId, companyId, personId });

  if (current) {
    await audit("contact", current.id, "update", { endedAt: null }, { endedAt: startedAt.toISOString() });
  }
  await audit("contact", contact.id, "create", null, { personId, companyId, role, startedAt: startedAt.toISOString() });

  revalidatePath(`/persons/${personId}`);
  revalidatePath(`/companies/${companyId}`);
  if (current) revalidatePath(`/companies/${current.companyId}`);
  return { success: true, companyId };
}

// "Person left company" — close contact + auto-create a follow-up task
export async function personLeftCompany(contactId: number, companyId: number, personId: number, endedAt?: Date) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const [contact] = await Promise.all([
    db.contact.findFirst({
      where: { id: contactId, tenantId },
      include: {
        person:  { select: { firstName: true, lastName: true } },
        company: { select: { name: true } },
      },
    }),
  ]);
  if (!contact) return { error: "Contact not found" };

  const leaveDate = endedAt ?? new Date();

  // Close the contact
  await db.contact.updateMany({
    where: { id: contactId, tenantId },
    data: { endedAt: leaveDate },
  });
  await audit("contact", contactId, "update", { endedAt: null }, { endedAt: leaveDate.toISOString() });

  // Auto-create follow-up task linked to the person
  const personName = [contact.person.lastName, contact.person.firstName].filter(Boolean).join(" ");
  const followUpDate = new Date();
  followUpDate.setDate(followUpDate.getDate() + 14); // 2 weeks

  await db.task.create({
    data: {
      tenantId,
      personId,
      companyId,
      title: `Utánkövetés: ${personName}: hol dolgozik most?`,
      description: `${personName} elhagyta a(z) ${contact.company.name} céget. Derítsd ki, hova ment, és tartsd fenn a kapcsolatot.`,
      type: "call",
      status: "created",
      dueDate: followUpDate,
    },
  });

  revalidatePath(`/companies/${companyId}`);
  revalidatePath(`/persons/${personId}`);
  revalidatePath("/tasks");
  return { success: true };
}
