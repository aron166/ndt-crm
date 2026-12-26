import { db } from "@/lib/db";
import { getLeadExtras } from "@/lib/leads/board";
import { minutesToFirstContact, tierAFlag } from "@/lib/leads/first-contact";
import { firstContactByLead } from "@/lib/leads/first-contact-query";
import type { LeadTransition } from "@/lib/leads/lifecycle";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import type { LeadRow } from "../table/rows";
import type { Lead } from "../LeadCard";
import { movesOf, wordOf } from "./cards";

/** The rows of the list as cards, in the same order: stage, value and next step are the row's, so both pictures say the same. */
export async function loadCards(tenantId: number, rows: LeadRow[], stages: LeadStatusDef[], table: readonly LeadTransition[], now: Date): Promise<Lead[]> {
  const found = await db.lead.findMany({
    where: { tenantId, id: { in: rows.map((r) => r.id) } },
    select: {
      id: true, outcome: true, subject: true, serviceInterest: true, customFields: true, sourceApp: true, createdAt: true, attempts: true, recallDate: true, companyId: true,
      company: { select: { id: true, name: true } }, people: MAIN_PERSON,
      contact: { select: { id: true, phone: true, email: true, person: { select: { id: true, firstName: true, lastName: true, phone: true } } } },
    },
  });
  const leads = new Map(found.map(withMain).map((l) => [l.id, l]));
  const refs = [...leads.values()].map((l) => ({ id: l.id, companyId: l.companyId, personId: l.contact?.person?.id ?? null, createdAt: l.createdAt }));
  const [extras, first] = await Promise.all([getLeadExtras(tenantId, refs), firstContactByLead(tenantId, refs)]);
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  return rows.flatMap((r): Lead[] => {
    const l = leads.get(r.id);
    if (!l) return []; // deleted between the two reads
    // The reply waits for a check: the card says so, and shows no call to be late with.
    const held = r.held || r.saidNo, at = first.get(r.id) ?? null;
    return [{
      id: l.id, status: r.status, kind: r.kind, outcome: l.outcome, word: wordOf(r, stages), moves: movesOf(r, stages, table), value: r.value, tier: r.tier, owner: r.owner,
      company: l.company, contact: l.contact, subject: l.subject, serviceInterest: l.serviceInterest, customFields: l.customFields as Record<string, unknown> | null, sourceApp: l.sourceApp,
      createdAt: l.createdAt.toISOString(), attempts: l.attempts, recallDate: iso(l.recallDate), lostReason: r.lostReason, held,
      nextAction: r.nextAction, nextDue: iso(r.nextDue), callbackDueAt: held ? null : iso(extras.get(r.id)?.callbackDueAt),
      firstContactMin: minutesToFirstContact(l.createdAt, at), tierFlag: held ? null : tierAFlag(r.tier, l.createdAt, at, now), lastContactAt: iso(extras.get(r.id)?.lastContactAt),
    }];
  });
}
