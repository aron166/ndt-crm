import { db } from "@/lib/db";
import { openChecks } from "@/lib/leads/do-not-call";
import { isClosed, PAUSED } from "@/lib/leads/kinds";
import { stepDues } from "@/lib/leads/step-due";
import { familyFirst } from "@/lib/utils";
import { MAIN_PERSON } from "./main-contact";
import { cleanRoles, type PersonRole } from "./roles";
import { standings, type Standing } from "./standing";
import { titleOf } from "./title";

export interface OpportunityRow extends Standing {
  id: number; title: string; closed: boolean;
  company: string | null; mainContact: string | null; owner: string | null;
  /** On a person's page: what they are in it. */
  roles: PersonRole[]; isMain: boolean;
  value: number | null; nextAction: string | null; nextDue: Date | null; pausedUntil: Date | null; created: Date;
}

/** Everything open and closed with one company, or with one person in it in any role. Open ones first, then the newest. */
export async function opportunitiesOf(tenantId: number, of: { companyId: number } | { personId: number }): Promise<OpportunityRow[]> {
  const personId = "personId" in of ? of.personId : null;
  const leads = await db.lead.findMany({
    where: { tenantId, ...(personId != null ? { people: { some: { personId } } } : { companyId: (of as { companyId: number }).companyId }) },
    orderBy: { id: "desc" }, take: 100,
    select: {
      id: true, status: true, outcome: true, subject: true, serviceInterest: true, estimatedValue: true, nextAction: true, nextDue: true, recallDate: true, createdAt: true,
      company: { select: { name: true } }, assignedTo: { select: { name: true } }, people: MAIN_PERSON,
    },
  });
  const [standing, checks, mine, dueOf] = await Promise.all([
    standings(tenantId, leads),
    openChecks(tenantId),
    personId == null ? [] : db.opportunityPerson.findMany({ where: { tenantId, personId, leadId: { in: leads.map((l) => l.id) } }, select: { leadId: true, roles: true, isMain: true } }),
    stepDues(tenantId, leads.map((l) => l.id)),
  ]);
  const waits = new Set(checks.map((c) => c.id));
  return leads.map((l): OpportunityRow => {
    const st = standing.get(l.id)!;
    const main = l.people[0]?.person;
    const on = mine.find((m) => m.leadId === l.id);
    const step = !waits.has(l.id) && !isClosed(st);
    return {
      ...st, id: l.id, title: titleOf(l) ?? "Enquiry", closed: isClosed(st),
      company: l.company?.name ?? null, mainContact: familyFirst(main), owner: l.assignedTo?.name ?? null,
      roles: cleanRoles(on?.roles ?? []), isMain: on?.isMain ?? false,
      value: st.offer ?? (l.estimatedValue == null ? null : Number(l.estimatedValue)),
      nextAction: step ? l.nextAction : null, nextDue: step ? dueOf(l) : null,
      pausedUntil: l.status === PAUSED && l.outcome === "open" ? l.recallDate : null, created: l.createdAt,
    };
  }).sort((a, b) => Number(a.closed) - Number(b.closed) || b.id - a.id);
}
