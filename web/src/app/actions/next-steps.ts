"use server";

import { revalidatePath } from "next/cache";
import { currentTenantId } from "@/lib/access/current";
import { userLeadCtx } from "@/lib/actor";
import { saveNextStep, type NextStepInput, type StepOf } from "@/lib/next-steps";

/** The next step of a company or a person, with no opportunity behind it. */
export async function saveNextStepAction(of: StepOf, input: NextStepInput | Partial<NextStepInput>, taskId?: number | null) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const res = await saveNextStep(tenantId, "companyId" in of ? { companyId: of.companyId } : { personId: of.personId }, input, taskId);
  if ("error" in res) return res;
  for (const p of ["/", "/tasks", "companyId" in of ? `/companies/${of.companyId}` : `/persons/${of.personId}`]) revalidatePath(p);
  return { success: true as const };
}
