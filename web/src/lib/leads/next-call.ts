import type { Prisma } from "@prisma/client";

/**
 * The lead's next step is a call on this date. A parked (recall) lead is read by its recall date, so that moves too, and the
 * reason with it: a lead parked as unreachable that now has a call planned must not be closed as unreachable on that day.
 */
export async function setNextCall(
  tx: Pick<Prisma.TransactionClient, "lead">, tenantId: number, leadId: number, nextAction: string, due: Date, opts: { onlyParked?: boolean } = {},
): Promise<void> {
  if (!opts.onlyParked) await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { nextAction, nextDue: due } });
  await tx.lead.updateMany({
    where: { id: leadId, tenantId, status: "recall" },
    data: { nextAction, nextDue: due, recallDate: due, recallReason: "timing" },
  });
}
