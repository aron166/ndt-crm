"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";

import { CORRECTED_PHONE } from "@/lib/leads/lead-phone";
import { telHref } from "@/lib/phone";
import { getActor, requireCrmUser } from "@/lib/actor";
import { asActor } from "@/lib/leads/actor-stamp";

const TENANT_ID = 1;

export async function createPerson(data: {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
  notes?: string;
}) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const firstName = data.firstName.trim();
  const lastName  = data.lastName.trim();
  if (!firstName && !lastName) return { error: "A személy neve kötelező" };

  const person = await db.person.create({
    data: {
      tenantId:   TENANT_ID,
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

export async function updatePerson(
  id: number,
  data: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    linkedinUrl?: string;
    notes?: string;
  }
) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const person = await db.person.findFirst({
    where: { id, tenantId: TENANT_ID, deletedAt: null },
  });
  if (!person) return { error: "Személy nem található" };

  const before = {
    firstName: person.firstName, lastName: person.lastName, email: person.email,
  };

  await db.person.update({
    where: { id },
    data: {
      firstName:   data.firstName?.trim()   ?? person.firstName,
      lastName:    data.lastName?.trim()    ?? person.lastName,
      email:       data.email?.trim()       ?? person.email,
      phone:       data.phone?.trim()       ?? person.phone,
      linkedinUrl: data.linkedinUrl?.trim() ?? person.linkedinUrl,
      notes:       data.notes?.trim()       ?? person.notes,
    },
  });
  // The person's leads dial the number that came with them; the one we typed now is newer than that.
  const phone = data.phone?.trim();
  if (phone && phone !== person.phone?.trim() && telHref(phone)) {
    const { userId } = await getActor(TENANT_ID);
    await asActor({ userId }, (tx) => tx.$executeRaw`
      UPDATE "leads" l SET "custom_fields" = (CASE WHEN jsonb_typeof(l."custom_fields") = 'object' THEN l."custom_fields" ELSE '{}'::jsonb END) || jsonb_build_object(${CORRECTED_PHONE}::text, ${phone}::text)
        FROM "contacts" c
       WHERE c."id" = l."contact_id" AND c."person_id" = ${id} AND l."tenant_id" = ${TENANT_ID} AND l."outcome" = 'open' AND l."converted_deal_id" IS NULL`);
    revalidatePath("/leads");
  }
  await audit("person", id, "update", before, {
    firstName: data.firstName ?? person.firstName,
    lastName:  data.lastName  ?? person.lastName,
  });

  revalidatePath("/persons");
  revalidatePath(`/persons/${id}`);
  return { success: true };
}

export async function deletePerson(id: number) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const person = await db.person.findFirst({
    where: { id, tenantId: TENANT_ID, deletedAt: null },
    select: { firstName: true, lastName: true },
  });
  if (!person) return { error: "Személy nem található" };

  await db.person.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit("person", id, "delete", { firstName: person.firstName, lastName: person.lastName }, null);

  revalidatePath("/persons");
  return { success: true };
}

export async function restorePerson(id: number) {
  const denied = await requireCrmUser(TENANT_ID);
  if (denied) return { error: denied };
  const person = await db.person.findFirst({
    where: { id, tenantId: TENANT_ID },
    select: { firstName: true, lastName: true, deletedAt: true },
  });
  if (!person) return { error: "Személy nem található" };
  if (!person.deletedAt) return { success: true }; // already active

  await db.person.update({ where: { id }, data: { deletedAt: null } });
  await audit("person", id, "update", { deletedAt: person.deletedAt }, { deletedAt: null });

  revalidatePath("/persons");
  revalidatePath(`/persons/${id}`);
  return { success: true };
}
