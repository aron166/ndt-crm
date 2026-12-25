import { db } from "@/lib/db";

/**
 * Ids taken from a form must belong to this tenant before they are written onto a deal or a task, and a deleted company or
 * person counts as not there. Returns an error message or null.
 */
export async function foreignIdError(tenantId: number, ids: {
  companyId?: number | null; personId?: number | null; pipelineId?: number | null; stageId?: number | null;
}): Promise<string | null> {
  const { companyId, personId, pipelineId, stageId } = ids;
  const select = { id: true };
  if (companyId != null && !(await db.company.findFirst({ where: { id: companyId, tenantId, deletedAt: null }, select }))) return "Cég nem található";
  if (personId != null && !(await db.person.findFirst({ where: { id: personId, tenantId, deletedAt: null }, select }))) return "Személy nem található";
  if (pipelineId != null && !(await db.pipeline.findFirst({ where: { id: pipelineId, tenantId }, select }))) return "Pipeline nem található";
  if (stageId != null && !(await db.pipelineStage.findFirst({ where: { id: stageId, pipeline: { tenantId } }, select }))) return "Szakasz nem található";
  return null;
}
