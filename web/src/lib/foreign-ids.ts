import { db } from "@/lib/db";

/**
 * Ids taken from a form must belong to this tenant before they are written onto a task, and a deleted company or
 * person counts as not there. Returns an error message or null.
 */
export async function foreignIdError(tenantId: number, ids: {
  companyId?: number | null; personId?: number | null;
}): Promise<string | null> {
  const { companyId, personId } = ids;
  const select = { id: true };
  if (companyId != null && !(await db.company.findFirst({ where: { id: companyId, tenantId, deletedAt: null }, select }))) return "Company not found";
  if (personId != null && !(await db.person.findFirst({ where: { id: personId, tenantId, deletedAt: null }, select }))) return "Person not found";
  return null;
}
