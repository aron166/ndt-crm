"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { userLeadCtx } from "@/lib/actor";
import { currentTenantId } from "@/lib/access/current";
import { signOffWork } from "@/lib/documents/service";
import { SIGNATURE_MAX_BYTES, SIGNOFF_TEXT_MAX } from "@/lib/documents/document";
import { en } from "@/lib/en";
import { syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import type { LeadCtx } from "@/lib/leads/service";
import { db } from "@/lib/db";
import { assignWork, cancelWork, completeWork, invoiceWork, NOTE_MAX, noteWork, payWork, setWorkDate, startWork, undoWork } from "@/lib/work/service";

// The steps of a job. Gated like every action: a signed-in user of this business.

const id = z.number().int().positive();
const stepSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("start"), back: z.coerce.date() }),
  z.object({ do: z.literal("done") }),
  z.object({ do: z.literal("invoice"), number: z.string().trim().min(1, "Write the number of the invoice").max(100), due: z.coerce.date().optional() }),
  z.object({ do: z.literal("paid") }),
  z.object({ do: z.literal("cancel"), reason: z.string().trim().min(3, "Say why it is cancelled").max(500) }),
  z.object({ do: z.literal("undo") }),
  z.object({ do: z.literal("date"), due: z.coerce.date() }),
  z.object({ do: z.literal("owner"), userId: id }),
  z.object({ do: z.literal("note"), note: z.string().trim().min(1, "The note is empty").max(NOTE_MAX) }),
]);
export type WorkStep = z.input<typeof stepSchema>;

const run = (workId: number, s: z.output<typeof stepSchema>, ctx: LeadCtx) => {
  switch (s.do) {
    case "start": return startWork(workId, s.back, ctx);
    case "done": return completeWork(workId, ctx);
    case "invoice": return invoiceWork(workId, { number: s.number, due: s.due }, ctx);
    case "paid": return payWork(workId, ctx);
    case "cancel": return cancelWork(workId, s.reason, ctx);
    case "undo": return undoWork(workId, ctx);
    case "date": return setWorkDate(workId, s.due, ctx);
    case "owner": return assignWork(workId, s.userId, ctx);
    case "note": return noteWork(workId, s.note, ctx);
  }
};

async function changed(tenantId: number, workId: number) {
  for (const path of ["/work", `/work/${workId}`, "/", "/tasks", "/leads"]) revalidatePath(path);
  // The end of a demo moves its sale on, and with it the calls in the calendar.
  const w = await db.work.findFirst({ where: { id: workId, tenantId, kind: "demo" }, select: { leadId: true } });
  if (w) { revalidatePath(`/leads/${w.leadId}`); await syncLeadCallbackEvents(tenantId, w.leadId); }
}

export async function workStepAction(workId: number, step: WorkStep): Promise<{ success: true } | { error: string }> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const parsed = stepSchema.safeParse(step);
  if (!id.safeParse(workId).success || !parsed.success) return { error: parsed.error?.issues[0]?.message ?? "Invalid data" };
  const r = await run(workId, parsed.data, ctx);
  if ("error" in r) return { error: en(r.error) };
  await changed(tenantId, workId);
  return { success: true };
}

const signOffSchema = z.object({
  signerName: z.string().trim().min(2).max(200),
  signature: z.string().max(SIGNATURE_MAX_BYTES),
  doneScope: z.string().trim().min(3).max(SIGNOFF_TEXT_MAX),
  scopeChange: z.object({
    text: z.string().trim().min(3).max(SIGNOFF_TEXT_MAX),
    // No coercion: "" or null must not become a 0 Ft scope change (Vanda #B6).
    newNetHuf: z.number().finite().min(0).max(1_000_000_000),
  }).nullable().optional(),
}).strict();
export type SignOffActionInput = z.input<typeof signOffSchema>;

export async function signOffWorkAction(workId: number, input: SignOffActionInput) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  if (!id.safeParse(workId).success) return { error: "Job not found" };
  const parsed = signOffSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const r = await signOffWork(workId, parsed.data, ctx);
  await changed(tenantId, workId);
  return r;
}
