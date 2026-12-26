import { db } from "@/lib/db";
import { nextStepIn, type ListedStep } from "@/lib/next-steps";
import { FACTS, factsOf, OPEN_WORK } from "@/lib/work/read";
import { dueOf, stepOf } from "@/lib/work/work";

/** What comes next with each company: its own step, that of an open opportunity or that of a running job, whichever is sooner. */
export async function companySteps(tenantId: number, ids: number[], now: Date): Promise<Map<number, ListedStep>> {
  if (ids.length === 0) return new Map();
  const [steps, jobs] = await Promise.all([
    nextStepIn(tenantId, "company", ids),
    db.work.findMany({ where: { tenantId, companyId: { in: ids }, ...OPEN_WORK }, select: { ...FACTS, companyId: true } }),
  ]);
  for (const job of jobs) {
    const facts = factsOf(job, now), due = dueOf(facts, now), title = stepOf(facts, now), known = steps.get(job.companyId!);
    if (due && title && (!known || due < known.due)) steps.set(job.companyId!, { title, due });
  }
  return steps;
}
