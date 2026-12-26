"use server";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";

import { CORRECTED_PHONE, leadPhone, samePhone } from "@/lib/leads/lead-phone";
import { telHref } from "@/lib/phone";
import { getActor, requireCrmUser, requirePermission } from "@/lib/actor";
import { asActor } from "@/lib/leads/actor-stamp";
import { MAIN_PERSON, mainIs, withMain } from "@/lib/opportunities/main-contact";
import { OPEN_WORK } from "@/lib/work/read";
import { currentTenantId } from "@/lib/access/current";

export async function createPerson(data: {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
  notes?: string;
}) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const firstName = data.firstName.trim();
  const lastName  = data.lastName.trim();
  if (!firstName && !lastName) return { error: "The person's name is required" };

  const person = await db.person.create({
    data: {
      tenantId,
      firstName:  firstName || lastName,
      lastName:   lastName  || firstName,
      email:      data.email?.trim()       || null,
      phone:      data.phone?.trim()       || null,
      linkedinUrl: data.linkedinUrl?.trim() || null,
      notes:      data.notes?.trim()       || null,
    },
  });
  await audit("person", person.id, "create", null, { firstName, lastName });

  revalidatePath("/persons");
  return { success: true, id: person.id };
}

/**
 * A person's leads dial the number that came with them; the one typed on the person page is newer than that. It goes on every
 * lead that would dial another one, lost ones too: "Rossz szám" closes the lead, and it may be opened again. No usable number:
 * our earlier correction goes, and the lead is back to what it came with.
 */
async function correctLeadPhones(tx: Prisma.TransactionClient, personId: number, phone: string | null): Promise<void> {
  const tenantId = await currentTenantId();
  const leads = (await tx.lead.findMany({
    // A private person is on the lead without a company between them. A won one is still dialled while its job runs.
    where: { tenantId, AND: [
      { OR: [{ contact: { personId } }, { contactId: null, ...mainIs(personId) }] },
      { OR: [{ outcome: { in: ["open", "lost"] }, convertedDealId: null }, { works: { some: OPEN_WORK } }] },
    ] },
    select: { id: true, sourceApp: true, customFields: true, people: MAIN_PERSON, contact: { select: { phone: true, person: { select: { phone: true } } } } },
  })).map(withMain);
  const usable = telHref(phone) != null;
  const ids = leads.filter((l) => !usable || !samePhone(leadPhone(l), phone)).map((l) => l.id);
  if (ids.length === 0) return;
  // Written key by key in the database, so another field saved at the same moment is not lost.
  if (usable) {
    await tx.$executeRaw`
      UPDATE "leads" SET "custom_fields" = (CASE WHEN jsonb_typeof("custom_fields") = 'object' THEN "custom_fields" ELSE '{}'::jsonb END) || jsonb_build_object(${CORRECTED_PHONE}::text, ${phone}::text)
       WHERE "id" = ANY(${ids}) AND "tenant_id" = ${tenantId}`;
  } else {
    await tx.$executeRaw`
      UPDATE "leads" SET "custom_fields" = "custom_fields" - ${CORRECTED_PHONE}::text
       WHERE "id" = ANY(${ids}) AND "tenant_id" = ${tenantId} AND jsonb_typeof("custom_fields") = 'object' AND "custom_fields" ? ${CORRECTED_PHONE}::text`;
  }
}

/** What was typed over what is there: not sent keeps it, emptied clears it. */
const text = (typed: string | undefined, now: string | null) => (typed === undefined ? now : typed.trim() || null);

export async function updatePerson(
  id: number,
  data: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    linkedinUrl?: string;
    notes?: string;
    /** Nothing was changed: `phone` is the number that stood on the screen, and it is right. */
    onlyConfirm?: boolean;
  }
) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const person = await db.person.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!person) return { error: "Person not found" };

  if (data.onlyConfirm && (data.phone?.trim() ?? "") !== (person.phone?.trim() ?? "")) return { error: "The number was changed in the meantime. Refresh the page" };

  const before = {
    firstName: person.firstName, lastName: person.lastName, email: person.email,
  };

  const next = {
    firstName:   data.firstName?.trim()   ?? person.firstName,
    lastName:    data.lastName?.trim()    ?? person.lastName,
    email:       text(data.email, person.email),
    linkedinUrl: text(data.linkedinUrl, person.linkedinUrl),
    notes:       text(data.notes, person.notes),
  };
  if (!next.firstName && !next.lastName) return { error: "Give at least one name" };
  const phone = data.phone === undefined ? person.phone : data.phone.trim() || null;
  // The form sends every field. A save that changes nothing else confirms the number: they looked at it and it is right.
  const confirmed = (Object.keys(next) as (keyof typeof next)[]).every((k) => next[k] === person[k]);
  const phoneSaved = data.phone !== undefined && (phone !== (person.phone?.trim() || null) || (confirmed && phone !== null));
  const { userId } = phoneSaved ? await getActor(tenantId) : { userId: null };
  // Person and leads together: a half saved correction would look done on the person page and still dial the old number.
  await asActor({ userId }, async (tx) => {
    await tx.person.update({ where: { id }, data: { ...next, phone } });
    if (phoneSaved) await correctLeadPhones(tx, id, phone);
  });
  if (phoneSaved) revalidatePath("/leads");
  await audit("person", id, "update", before, {
    firstName: data.firstName ?? person.firstName,
    lastName:  data.lastName  ?? person.lastName,
  });

  revalidatePath("/persons");
  revalidatePath(`/persons/${id}`);
  return { success: true };
}

export async function deletePerson(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "records.delete");
  if (denied) return { error: denied };
  const person = await db.person.findFirst({
    where: { id, tenantId, deletedAt: null },
    select: { firstName: true, lastName: true },
  });
  if (!person) return { error: "Person not found" };

  await db.person.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit("person", id, "delete", { firstName: person.firstName, lastName: person.lastName }, null);

  revalidatePath("/persons");
  return { success: true };
}

export async function restorePerson(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const person = await db.person.findFirst({
    where: { id, tenantId },
    select: { firstName: true, lastName: true, deletedAt: true },
  });
  if (!person) return { error: "Person not found" };
  if (!person.deletedAt) return { success: true }; // already active

  await db.person.update({ where: { id }, data: { deletedAt: null } });
  await audit("person", id, "update", { deletedAt: person.deletedAt }, { deletedAt: null });

  revalidatePath("/persons");
  revalidatePath(`/persons/${id}`);
  return { success: true };
}
