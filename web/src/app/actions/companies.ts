"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { geocode } from "@/lib/integrations/google_maps";
import { audit } from "@/lib/audit";
import { normalizeAccountType, normalizeStatus } from "@/lib/import/normalize";

import { requireCrmUser, requirePermission } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";

export async function createCompany(data: {
  name: string;
  vatNumber?: string;
  status?: string;
  accountType?: string;
  city?: string;
  county?: string;
  address?: string;
  zipCode?: string;
  country?: string;
  website?: string;
}) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const name = data.name.trim();
  if (!name) return { error: "The company name is required" };

  const vatNumber = data.vatNumber?.trim() || null;

  const status = normalizeStatus(data.status);
  if (status === undefined) return { error: `Unknown status: ${data.status}` };
  const accountType = normalizeAccountType(data.accountType);
  if (accountType === undefined) return { error: `Unknown account type: ${data.accountType}` };

  if (vatNumber) {
    const existing = await db.company.findFirst({
      where: { tenantId, vatNumber, deletedAt: null },
      select: { id: true, name: true },
    });
    if (existing) return { error: `This tax number already exists: ${existing.name}` };
  }

  const company = await db.company.create({
    data: {
      tenantId,
      name,
      vatNumber,
      status:      status ?? "active",
      accountType,
      city:        data.city?.trim()        || null,
      county:      data.county?.trim()      || null,
      address:     data.address?.trim()     || null,
      zipCode:     data.zipCode?.trim()     || null,
      country:     data.country?.trim()     || null,
      website:     data.website?.trim()     || null,
    },
  });
  await audit("company", company.id, "create", null, { name, vatNumber });

  revalidatePath("/companies");
  return { success: true, id: company.id };
}

/** What was typed over what is there: not sent keeps it, emptied clears it. */
const text = (typed: string | undefined, now: string | null) => (typed === undefined ? now : typed.trim() || null);

export async function updateCompany(
  id: number,
  data: {
    name?: string;
    vatNumber?: string;
    status?: string;
    accountType?: string;
    city?: string;
    county?: string;
    address?: string;
    zipCode?: string;
    country?: string;
    website?: string;
    pipelineStatus?: string;
  }
) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const company = await db.company.findFirst({
    where: { id, tenantId, deletedAt: null },
  });
  if (!company) return { error: "Company not found" };

  // An unchanged value passes through untouched, so a legacy non-canonical value
  // never blocks an unrelated edit (the inline editor sends every field).
  const status = !data.status || data.status === company.status ? null : normalizeStatus(data.status);
  if (status === undefined) return { error: `Unknown status: ${data.status}` };
  const accountType = !data.accountType || data.accountType === company.accountType
    ? undefined : normalizeAccountType(data.accountType);
  if (accountType === undefined && data.accountType && data.accountType !== company.accountType) {
    return { error: `Unknown account type: ${data.accountType}` };
  }

  const before = { name: company.name, status: company.status, accountType: company.accountType, city: company.city };

  const updated = await db.company.update({
    where: { id },
    data: {
      name:           data.name?.trim()          || company.name,
      vatNumber:      text(data.vatNumber, company.vatNumber),
      status:         status ?? company.status,
      accountType:    accountType === undefined ? company.accountType : accountType,
      city:           text(data.city, company.city),
      county:         text(data.county, company.county),
      address:        text(data.address, company.address),
      zipCode:        text(data.zipCode, company.zipCode),
      country:        text(data.country, company.country),
      website:        text(data.website, company.website),
      pipelineStatus: data.pipelineStatus?.trim() || company.pipelineStatus,
    },
  });
  await audit("company", id, "update", before, {
    name: updated.name, status: updated.status, accountType: updated.accountType, city: updated.city,
  });

  revalidatePath("/companies");
  revalidatePath(`/companies/${id}`);
  return { success: true };
}

export async function deleteCompany(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "records.delete");
  if (denied) return { error: denied };
  const company = await db.company.findFirst({
    where: { id, tenantId, deletedAt: null },
    select: { name: true },
  });
  if (!company) return { error: "Company not found" };

  await db.company.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit("company", id, "delete", { name: company.name }, null);

  revalidatePath("/companies");
  return { success: true };
}

export async function restoreCompany(id: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const company = await db.company.findFirst({
    where: { id, tenantId },
    select: { name: true, deletedAt: true },
  });
  if (!company) return { error: "Company not found" };
  if (!company.deletedAt) return { success: true };

  await db.company.update({ where: { id }, data: { deletedAt: null } });
  await audit("company", id, "update", { deletedAt: company.deletedAt }, { deletedAt: null });

  revalidatePath("/companies");
  revalidatePath(`/companies/${id}`);
  return { success: true };
}

export async function geocodeCompany(companyId: number) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };
  const company = await db.company.findFirst({
    where: { id: companyId, tenantId },
    select: { address: true, city: true, zipCode: true, county: true, country: true },
  });
  if (!company) return { error: "Company not found" };

  const addressParts = [company.address, company.zipCode, company.city, company.county, company.country ?? "Magyarország"];
  const addressStr = addressParts.filter(Boolean).join(", ");
  if (!addressStr.trim()) return { error: "No address set" };

  const result = await geocode(addressStr);
  if (!result) return { error: "Geocoding failed: check the API key and the address" };

  await db.company.update({
    where: { id: companyId },
    data: { lat: result.lat, lng: result.lng, geocodedAt: new Date() },
  });

  revalidatePath(`/companies/${companyId}`);
  return { success: true, lat: result.lat, lng: result.lng, formatted: result.formatted };
}
