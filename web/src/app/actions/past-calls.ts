"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { NOT_A_CRM_USER, userLeadCtx } from "@/lib/actor";
import { openLeadForKnownCompany } from "@/lib/leads/from-call";
import { reportError } from "@/lib/report-error";
import { recordCall } from "./outreach";
import { addSuppression } from "./suppressions";
import { loadSuppressionSet, isSuppressed } from "@/lib/suppression";
import { PAST_OUTCOMES, type PastOutcome } from "@/app/(app)/companies/past/past";

const TENANT_ID = 1;

/** Which /calls outcome each button is. "Elértem" says nothing about interest, so it changes no status. */
const AS_CALL: Record<PastOutcome, { outcome: string; keepStatus?: boolean }> = {
  no_answer: { outcome: "no_answer" },
  reached: { outcome: "note_only" },
  work: { outcome: "wants" },
  bad_number: { outcome: "bad_number", keepStatus: true },
  do_not_call: { outcome: "not_interested" },
};

/**
 * One tap on Régi ügyfelek. The call itself always goes through recordCall (the one call writer).
 * "Van munka" opens the lead first, so the call is logged on it. "Ne keressük" also puts the contact's
 * e-mail addresses on the suppression list; that list holds only addresses, so `suppressed` is false when
 * the contact has none (the logged call keeps the company off this list and off /calls either way).
 */
export async function logPastCall(input: { companyId: number; contactId: number | null; outcome: PastOutcome }): Promise<
  { success: true; leadId: number | null; suppressed: boolean } | { error: string }
> {
  const ctx = await userLeadCtx(TENANT_ID);
  if ("error" in ctx) return { error: ctx.error };
  const userId = ctx.userId;
  if (userId == null) return { error: NOT_A_CRM_USER };
  // PROPOSAL copy (error strings)
  const button = PAST_OUTCOMES.find((o) => o.key === input.outcome);
  if (!button) return { error: "Ismeretlen kimenetel" };
  if (!Number.isInteger(input.companyId)) return { error: "Cég nem található" };
  const company = await db.company.findFirst({
    where: { id: input.companyId, tenantId: TENANT_ID, deletedAt: null }, select: { id: true, name: true },
  });
  if (!company) return { error: "Cég nem található" };
  const contact = input.contactId == null ? null : await db.contact.findFirst({
    where: { id: input.contactId, tenantId: TENANT_ID, companyId: company.id },
    select: { id: true, email: true, person: { select: { id: true, email: true } } },
  });
  if (input.contactId != null && !contact) return { error: "Kapcsolattartó nem található" };

  let leadId: number | null = null;
  if (input.outcome === "work") {
    ({ leadId } = await openLeadForKnownCompany({ tenantId: TENANT_ID, userId }, {
      companyId: company.id, companyName: company.name, contactId: contact?.id ?? null, personId: contact?.person.id ?? null,
    }));
  }

  const { outcome, keepStatus } = AS_CALL[input.outcome];
  const call = await recordCall({ companyId: company.id, personId: contact?.person.id ?? null, outcome, notes: button.label, keepStatus });
  if ("error" in call) return call;

  let suppressed = false;
  if (input.outcome === "do_not_call") {
    const emails = [...new Set([contact?.email, contact?.person.email].map((e) => e?.trim().toLowerCase() ?? "")
      .filter((e) => /^[^@\s]+@[^@\s]+$/.test(e)))]; // a bare "@ceg.hu" would list the whole domain
    for (const email of emails) {
      const form = new FormData();
      form.set("target", email);
      form.set("requestedAt", new Date().toISOString().slice(0, 10));
      form.set("channel", "phone");
      form.set("source", "Régi ügyfelek");
      const r = await addSuppression(form);
      if ("error" in r) reportError("pastCalls.suppress", new Error(r.error), { companyId: company.id });
    }
    // Read back instead of trusting the write: an address that was already listed counts too.
    const set = emails.length ? await loadSuppressionSet(TENANT_ID) : null;
    suppressed = set != null && emails.every((e) => isSuppressed(e, set));
  }

  revalidatePath("/companies/past");
  revalidatePath("/leads");
  return { success: true, leadId, suppressed };
}
