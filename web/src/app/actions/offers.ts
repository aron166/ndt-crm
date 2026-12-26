"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission, userLeadCtx } from "@/lib/actor";
import { OFFER_TEMPLATES } from "@/lib/offers/offer";
import { createLeadOffer, deleteDraftOffer, markLeadOfferSent, sendLeadOffer, takeBackOffer } from "@/lib/offers/service";
import { TAKEN_BACK, type TakenBack } from "@/lib/offers/sending";
import { currentTenantId } from "@/lib/access/current";
import { en } from "@/lib/en";
import { syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import { acceptOffer } from "@/lib/leads/service";
import { PROOF_NEEDED } from "@/lib/work/accept";
import { ACCEPTED_VIA, PROOF_MAX, PROOF_MIN } from "@/lib/work/work";

// Lead offers (raw60): create (a draft, moves no stage, sends nothing), the MANUAL
// send button, and the yes of the customer. Every export is gated.

const createSchema = z.object({
  template: z.enum(OFFER_TEMPLATES),
  areaM2: z.coerce.number().positive().max(1_000_000).optional(),
  bigPackage: z.enum(["standard", "unlimited"]).optional(),
  months: z.coerce.number().int().positive().max(120).optional(),
  /** Only for a lead that has no company yet; a private person needs none. */
  companyName: z.string().trim().min(2).max(200).optional(),
  /** The company of that name the person picked, or "another one with the same name". */
  companyId: z.number().int().positive().optional(),
  newCompany: z.boolean().optional(),
  /** 0 = free, only for a demo. */
  netHuf: z.coerce.number().min(0).max(1_000_000_000).optional(),
}).strict().refine((d) => d.netHuf !== 0 || d.template === "demo", "Only a demo can be free: write the price");
export type CreateOfferInput = z.input<typeof createSchema>;

function revalidateLead(leadId: number) {
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
}

export async function createLeadOfferAction(leadId: number, input: CreateOfferInput) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const r = await createLeadOffer(leadId, parsed.data, ctx);
  revalidateLead(leadId);
  return r;
}

async function leadOfQuote(quoteId: number): Promise<number | null> {
  const tenantId = await currentTenantId();
  const q = await db.quote.findFirst({ where: { id: quoteId, tenantId }, select: { leadId: true } });
  return q?.leadId ?? null;
}

export async function sendLeadOfferAction(quoteId: number, again = false) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const r = await sendLeadOffer(quoteId, ctx, { again: again === true });
  const leadId = await leadOfQuote(quoteId);
  if (leadId) revalidateLead(leadId);
  return r;
}

/** "Elküldtem": handed over outside the CRM. Sends nothing. */
export async function markLeadOfferSentAction(quoteId: number) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(quoteId)) return { error: "Offer not found" };
  const r = await markLeadOfferSent(quoteId, ctx);
  const leadId = await leadOfQuote(quoteId);
  if (leadId) revalidateLead(leadId);
  return r;
}

/** It was refused, or it never went out: the offer no longer waits for an answer, and the sale stays open. */
export async function takeBackOfferAction(quoteId: number, how: TakenBack) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(quoteId) || !TAKEN_BACK.includes(how)) return { error: "Offer not found" };
  const r = await takeBackOffer(quoteId, how, ctx);
  const leadId = await leadOfQuote(quoteId);
  if (leadId) { revalidateLead(leadId); await syncLeadCallbackEvents(tenantId, leadId); }
  return "error" in r ? { error: en(r.error) } : r;
}

/** A draft made by mistake. */
export async function deleteDraftOfferAction(quoteId: number) {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "records.delete");
  if (denied) return { error: denied };
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(quoteId)) return { error: "Offer not found" };
  const leadId = await leadOfQuote(quoteId);
  const r = await deleteDraftOffer(quoteId, ctx);
  if (leadId) revalidateLead(leadId);
  return r;
}

const proofSchema = z.object({ via: z.enum(ACCEPTED_VIA), note: z.string().trim().min(PROOF_MIN, PROOF_NEEDED).max(PROOF_MAX) }).strict();

/** The customer said yes: a person confirms it and says how. Makes the job. */
export async function acceptOfferAction(quoteId: number, proof: { via: string; note: string }) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(quoteId)) return { error: "Offer not found" };
  const parsed = proofSchema.safeParse(proof);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const r = await acceptOffer(quoteId, parsed.data, ctx);
  const leadId = await leadOfQuote(quoteId);
  if (leadId) { revalidateLead(leadId); await syncLeadCallbackEvents(tenantId, leadId); }
  revalidatePath("/work");
  return "error" in r ? { error: en(r.error) } : r;
}
