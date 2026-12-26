import { db } from "@/lib/db";
import { getLeadExtras } from "@/lib/leads/board";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

/** When each company was last spoken or written to, from the calls and mails Sales reads for its own Last contact, or the date kept on
 *  the company when that is later. Not there: never. The same rule as `neverContacted` in lib/companies/filters. */
export async function lastContacts(tenantId: number, ids: number[]): Promise<Map<number, Date>> {
  if (ids.length === 0) return new Map();
  const [companies, own, leads] = await Promise.all([
    db.company.findMany({ where: { tenantId, id: { in: ids }, lastInteractionDate: { not: null } }, select: { id: true, lastInteractionDate: true } }),
    db.interaction.groupBy({ by: ["companyId"], where: { tenantId, companyId: { in: ids } }, _max: { occurredAt: true } }),
    db.lead.findMany({ where: { tenantId, companyId: { in: ids } }, select: { id: true, companyId: true, createdAt: true, contact: { select: { personId: true } }, people: MAIN_PERSON } }),
  ]);
  const extras = await getLeadExtras(tenantId, leads.map(withMain).map((l) => ({ id: l.id, companyId: l.companyId, personId: l.contact?.personId ?? null, createdAt: l.createdAt })));
  const last = new Map<number, Date>();
  const seen = (id: number | null, at: Date | null | undefined) => { if (id != null && at && !(last.get(id)! >= at)) last.set(id, at); };
  for (const c of companies) seen(c.id, c.lastInteractionDate);
  for (const i of own) seen(i.companyId, i._max.occurredAt);
  for (const l of leads) seen(l.companyId, extras.get(l.id)?.lastContactAt);
  return last;
}
