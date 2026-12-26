"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { OPEN_WORK } from "@/lib/work/read";
import { NOT_A_CRM_USER, userLeadCtx } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { openLeadForKnownCompany } from "@/lib/leads/from-call";
import { reportError } from "@/lib/report-error";
import { recordCall } from "./outreach";
import { addSuppression } from "./suppressions";
import { changeLeadStatus } from "@/lib/leads/service";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { outcomeMeta } from "@/lib/outreach/queue";
import { loadSuppressionSet, isSuppressed } from "@/lib/suppression";
import { splitAddresses } from "@/lib/suppression/match";
import { PAST_OUTCOMES, type PastOutcome } from "@/app/(app)/companies/past/past";
import { en, enError } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

const RETRY_MS = 60_000;

/** Which call outcome (lib/outreach/queue) each button is. "Elértem" says nothing about interest, so it changes no status. */
const AS_CALL: Record<PastOutcome, { outcome: string; keepStatus?: boolean; logAs?: "reached" }> = {
  no_answer: { outcome: "no_answer" },
  reached: { outcome: "note_only", logAs: "reached" },
  work: { outcome: "wants" },
  bad_number: { outcome: "bad_number", keepStatus: true },
  do_not_call: { outcome: "not_interested" },
};

/**
 * One tap on Régi ügyfelek. The call itself always goes through recordCall (the one call writer).
 * "Van munka" opens the lead first, so the call is logged on it. "Ne keressük" also puts the contact's
 * e-mail addresses on the suppression list; that list holds only addresses, so `suppressed` is false when
 * the contact has none (the logged call keeps the company off this list either way), and closes
 * the open lead with that reason. A running job is not closed by a tap: `keptLeadId` names it.
 * Safe to repeat: the same tap within a minute (a lost response) logs no second call.
 */
export async function logPastCall(input: { companyId: number; contactId: number | null; outcome: PastOutcome }): Promise<
  { success: true; leadId: number | null; suppressed: boolean; keptLeadId: number | null } | { error: string }
> {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return { error: ctx.error };
  const userId = ctx.userId;
  if (userId == null) return { error: NOT_A_CRM_USER };
  const button = PAST_OUTCOMES.find((o) => o.key === input.outcome);
  if (!button) return { error: "Unknown outcome" };
  if (!Number.isInteger(input.companyId)) return { error: "Company not found" };
  const company = await db.company.findFirst({
    where: { id: input.companyId, tenantId, deletedAt: null }, select: { id: true, name: true },
  });
  if (!company) return { error: "Company not found" };
  const contact = input.contactId == null ? null : await db.contact.findFirst({
    where: { id: input.contactId, tenantId, companyId: company.id },
    select: { id: true, email: true, person: { select: { id: true, email: true } } },
  });
  if (input.contactId != null && !contact) return { error: "Contact not found" };

  let leadId: number | null = null;
  if (input.outcome === "work") {
    ({ leadId } = await openLeadForKnownCompany({ tenantId, userId }, {
      companyId: company.id, companyName: company.name, contactId: contact?.id ?? null, personId: contact?.person.id ?? null,
    }));
  }

  const { outcome, keepStatus, logAs } = AS_CALL[input.outcome];
  const repeated = await db.interaction.findFirst({
    where: {
      tenantId, companyId: company.id, userId, type: "call", outcome: logAs ?? outcomeMeta(outcome)!.interactionOutcome,
      occurredAt: { gte: new Date(Date.now() - RETRY_MS) },
    },
    select: { id: true },
  });
  if (!repeated) {
    const call = await recordCall({ companyId: company.id, personId: contact?.person.id ?? null, outcome, notes: button.label, keepStatus, logAs });
    if ("error" in call) return enError(call);
  }

  let suppressed = false;
  let keptLeadId: number | null = null;
  if (input.outcome === "do_not_call") {
    // A bare "@ceg.hu" would list the whole domain.
    const emails = splitAddresses(contact?.email, contact?.person.email).filter((e) => /^[^@\s]+@[^@\s]+$/.test(e));
    const already = await loadSuppressionSet(tenantId);
    for (const email of emails) {
      if (isSuppressed(email, already)) continue;
      const form = new FormData();
      form.set("target", email);
      form.set("requestedAt", new Date().toISOString().slice(0, 10));
      form.set("channel", "phone");
      form.set("source", "Régi ügyfelek");
      const r = await addSuppression(form);
      if ("error" in r) reportError("pastCalls.suppress", new Error(r.error), { companyId: company.id });
    }
    // Read back instead of trusting the write: an address that was already listed counts too.
    const set = emails.length ? await loadSuppressionSet(tenantId) : null;
    suppressed = set != null && emails.every((e) => isSuppressed(e, set));

    // Nobody is to call them again: no open lead and no open call task of the company may ask for it.
    const open = await db.lead.findMany({
      where: { tenantId, companyId: company.id, outcome: "open", convertedDealId: null }, select: { id: true },
    });
    // Only a job that is still running keeps its lead, and the calls about it.
    const kept = [...new Set((await db.work.findMany({ where: { tenantId, companyId: company.id, ...OPEN_WORK }, select: { leadId: true } })).map((w) => w.leadId))];
    keptLeadId = kept[0] ?? null;
    for (const lead of open) {
      if (kept.includes(lead.id)) continue;
      const closed = await changeLeadStatus(lead.id, "lost", { ...ctx, userId }, {
        event: "lead_lost", lostReason: "other", lostNote: `${button.label} (Régi ügyfelek)`, skipAutomationActions: OUTBOUND_ACTION_TYPES,
      });
      if ("error" in closed) return { error: `The call is saved, but the lead stayed open: ${en(closed.error)}` };
    }
    // Won and lost leads can hold open calls too. Only the running job keeps its own.
    const openCalls: Prisma.TaskWhereInput = {
      tenantId, type: "call", status: { in: ["created", "not_started", "in_progress"] },
      AND: [
        { OR: [{ companyId: company.id }, { lead: { companyId: company.id } }] },
        // NOT IN alone drops the calls that have no lead.
        { OR: [{ leadId: null }, { leadId: { notIn: kept } }] },
      ],
    };
    for (const task of await db.task.findMany({ where: openCalls, select: { id: true, status: true } })) {
      const { count } = await db.task.updateMany({ where: { ...openCalls, id: task.id }, data: { status: "cancelled" } });
      if (count) await audit("task", task.id, "update", { status: task.status }, { status: "cancelled", reason: `${button.label} (Régi ügyfelek)` }, { tenantId });
    }
  }

  revalidatePath("/");
  revalidatePath("/companies/past");
  revalidatePath("/leads");
  return { success: true, leadId, suppressed, keptLeadId };
}
