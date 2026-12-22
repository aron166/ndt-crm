import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export interface Who { userId: number | null; agentId?: string | null }
/** Upkeep the CRM does by itself. */
export const SYSTEM: Who = { userId: null, agentId: "system" };
type Raw = Pick<Prisma.TransactionClient, "$executeRaw">;

/** Tells the database who is acting, for this transaction only: the triggers that write lead_events read it. */
export async function stampActor(tx: Raw, who: Who): Promise<void> {
  await tx.$executeRaw`SELECT set_config('crm.user_id', ${who.userId == null ? "" : String(who.userId)}, true), set_config('crm.agent', ${who.agentId ?? ""}, true)`;
}

/** One or more lead writes by a known actor, all or nothing. */
export function asActor<T>(who: Who, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => { await stampActor(tx, who); return write(tx); });
}
