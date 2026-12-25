import type { Prisma } from "@prisma/client";
import { stampActor, type Who } from "./actor-stamp";

type Data = Omit<Prisma.LeadUncheckedCreateInput, "id" | "source" | "sourceApp" | "channel" | "status" | "receivedDate">;

/** What every lead must say about itself, whatever door it came through: without these nothing can be compared later. */
export interface LeadFacts extends Data {
  tenantId: number;
  source: string;
  sourceApp: string;
  channel: string;
  status: string;
  receivedDate: Date;
}
/** Who it is with: a company, or a person with no company, whom the caller names in opportunity_people in the same transaction. */
export type With = { privatePersonId?: number };

export interface LeadWriter {
  $executeRaw: Prisma.TransactionClient["$executeRaw"];
  lead: { create(args: Prisma.LeadCreateArgs): Promise<{ id: number }> };
}

/**
 * The ONE door: every lead in the CRM is created here (open-lead.test.ts fails on any other lead.create).
 * The database logs the event itself; this makes sure the facts and the actor are there.
 */
export async function openLead(tx: LeadWriter, facts: LeadFacts, who: Who, { privatePersonId }: With = {}): Promise<{ id: number }> {
  if (facts.companyId == null && facts.contactId == null && privatePersonId == null) throw new Error("openLead: a person or a company is required");
  for (const k of ["source", "sourceApp", "channel"] as const) if (!facts[k].trim()) throw new Error(`openLead: ${k} is required`);
  await stampActor(tx, who);
  return tx.lead.create({ data: facts, select: { id: true } });
}
