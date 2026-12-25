"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { userLeadCtx } from "@/lib/actor";
import { OFFER_TEMPLATES } from "@/lib/offers/offer";
import { acceptLeadOffer, createLeadOffer, markLeadOfferSent, sendLeadOffer } from "@/lib/offers/service";

// Lead offers (raw60): create (a draft, moves no stage, sends nothing), the MANUAL
// send button, and the manual "Ajánlat elfogadva". Every export is gated.

const TENANT_ID = 1;

const createSchema = z.object({
  template: z.enum(OFFER_TEMPLATES),
  areaM2: z.coerce.number().positive().max(1_000_000).optional(),
  bigPackage: z.enum(["standard", "unlimited"]).optional(),
  months: z.coerce.number().int().positive().max(120).optional(),
  /** Only for a lead that has no company yet. */
  companyName: z.string().trim().min(2).max(200).optional(),
  /** The company of that name the person picked, or "another one with the same name". */
  companyId: z.number().int().positive().optional(),
  newCompany: z.boolean().optional(),
  netHuf: z.coerce.number().positive().max(1_000_000_000).optional(),
}).strict();
export type CreateOfferInput = z.input<typeof createSchema>;

function revalidateLead(leadId: number) {
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
}

export async function createLeadOfferAction(leadId: number, input: CreateOfferInput) {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Érvénytelen adat" };
  const r = await createLeadOffer(leadId, parsed.data, ctx);
  revalidateLead(leadId);
  return r;
}

async function leadOfQuote(quoteId: number): Promise<number | null> {
  const q = await db.quote.findFirst({ where: { id: quoteId, tenantId: TENANT_ID }, select: { leadId: true } });
  return q?.leadId ?? null;
}

export async function sendLeadOfferAction(quoteId: number, again = false) {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  const r = await sendLeadOffer(quoteId, ctx, { again: again === true });
  const leadId = await leadOfQuote(quoteId);
  if (leadId) revalidateLead(leadId);
  return r;
}

/** "Elküldtem": handed over outside the CRM. Sends nothing. */
export async function markLeadOfferSentAction(quoteId: number) {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(quoteId)) return { error: "Ajánlat nem található" };
  const r = await markLeadOfferSent(quoteId, ctx);
  const leadId = await leadOfQuote(quoteId);
  if (leadId) revalidateLead(leadId);
  return r;
}

export async function acceptLeadOfferAction(quoteId: number) {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return ctx;
  const r = await acceptLeadOffer(quoteId, ctx);
  const leadId = await leadOfQuote(quoteId);
  if (leadId) revalidateLead(leadId);
  return r;
}
