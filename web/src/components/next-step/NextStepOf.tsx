import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";
import { getActor } from "@/lib/actor";
import { db } from "@/lib/db";
import { nextStepsOf, type StepOf } from "@/lib/next-steps";
import { serializeDates } from "@/lib/serialize";
import { NextStep } from "./NextStep";

/** The next step of one customer, wherever it is asked: on their page, on a finished job, on a lost opportunity. */
export async function NextStepOf({ of, name, busy }: { of: StepOf; name: string; busy?: boolean }) {
  const tenantId = await currentTenantId();
  const [steps, users, { userId }] = await Promise.all([
    nextStepsOf(tenantId, of),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getActor(tenantId),
  ]);
  return <NextStep of={of} name={name} steps={serializeDates(steps)} users={users} me={userId} busy={busy} />;
}
