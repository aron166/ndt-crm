"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { userLeadCtx } from "@/lib/actor";
import { markLeadInvoiced, signOffLead } from "@/lib/documents/service";
import { SIGNATURE_MAX_BYTES, SIGNOFF_TEXT_MAX } from "@/lib/documents/document";
import { currentTenantId } from "@/lib/access/current";

// On-site sign-off (teljesítésigazolás). Gated like every action: a signed-in CRM user.

const signOffSchema = z.object({
  signerName: z.string().trim().min(2).max(200),
  signature: z.string().max(SIGNATURE_MAX_BYTES),
  doneScope: z.string().trim().min(3).max(SIGNOFF_TEXT_MAX),
  scopeChange: z.object({
    text: z.string().trim().min(3).max(SIGNOFF_TEXT_MAX),
    // No coercion: "" or null must not become a 0 Ft scope change (Vanda #B6).
    newNetHuf: z.number().finite().min(0).max(1_000_000_000),
  }).nullable().optional(),
  /** The visit the page showed. */
  visitTaskId: z.number().int().positive().optional(),
}).strict();
export type SignOffActionInput = z.input<typeof signOffSchema>;

export async function signOffLeadAction(leadId: number, input: SignOffActionInput) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(leadId) || leadId <= 0) return { error: "Invalid lead" };
  const parsed = signOffSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const r = await signOffLead(leadId, parsed.data, ctx);
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
  return r;
}

export async function markLeadInvoicedAction(leadId: number) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!Number.isInteger(leadId) || leadId <= 0) return { error: "Invalid lead" };
  const r = await markLeadInvoiced(leadId, ctx);
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
  return r;
}
