import { db } from "@/lib/db";
import { getLeadExtras } from "@/lib/leads/board";
import { openChecks } from "@/lib/leads/do-not-call";
import { contradicts, isClosed, PAUSED } from "@/lib/leads/kinds";
import { withMain } from "@/lib/opportunities/main-contact";
import { OFFER_TYPE_LABEL, offerTypeOf } from "@/lib/leads/lifecycle";
import { QUEUE_SELECT, toQueueRow } from "../queue/queue-data";
import { sourceLabel, type LeadRow } from "./rows";
import { standings } from "@/lib/opportunities/standing";
import { titleOf } from "@/lib/opportunities/title";

// ponytail: every lead of the business in one read, filtered in memory. Right for hundreds; past the cap the page says so
// and the filters move into SQL.
export const LEAD_CAP = 1000;

export async function loadLeadRows(tenantId: number): Promise<{ rows: LeadRow[]; total: number }> {
  const leads = (await db.lead.findMany({
    where: { tenantId },
    select: {
      ...QUEUE_SELECT, outcome: true, recallDate: true, source: true, channel: true, campaign: true, estimatedValue: true, offerType: true, intent: true, createdAt: true,
      companyId: true, assignedToId: true, assignedTo: { select: { name: true } },
      contact: { select: { personId: true, phone: true, role: true, person: { select: { firstName: true, lastName: true, phone: true } } } },
    },
    orderBy: { id: "desc" }, take: LEAD_CAP,
  })).map(withMain);
  const ids = leads.map((l) => l.id);
  const [total, checks, extras, calls, standing] = await Promise.all([
    leads.length < LEAD_CAP ? leads.length : db.lead.count({ where: { tenantId } }),
    openChecks(tenantId),
    getLeadExtras(tenantId, leads.map((l) => ({ id: l.id, companyId: l.companyId, personId: l.contact?.personId ?? null, createdAt: l.createdAt }))),
    db.interaction.groupBy({ by: ["leadId"], where: { tenantId, leadId: { in: ids }, type: "call", supersededBy: { none: {} } }, _count: { _all: true } }),
    standings(tenantId, leads),
  ]);
  const callsOf = new Map(calls.map((c) => [c.leadId, c._count._all]));
  const rows = leads.map((l): LeadRow => {
    const base = toQueueRow(l);
    const check = checks.find((c) => c.id === l.id);
    const { kind, job, offer } = standing.get(l.id)!;
    return {
      id: l.id, name: base.name, person: base.personName === base.name ? null : base.personName, town: base.town, phone: base.phone,
      kind, job,
      pausedUntil: l.status === PAUSED && l.outcome === "open" ? l.recallDate : null, title: null,
      conflict: contradicts(l), held: check != null && check.proposalId == null, saidNo: check?.proposalId != null,
      wants: l.offerType || l.intent ? OFFER_TYPE_LABEL[offerTypeOf(l)] : null,
      nextAction: check ? null : l.nextAction, nextDue: check ? null : l.nextDue,
      source: sourceLabel(l.source, l.channel), campaign: l.campaign,
      value: offer ?? (l.estimatedValue != null ? Number(l.estimatedValue) : null), offered: offer != null,
      ownerId: l.assignedToId, owner: l.assignedTo?.name ?? null,
      calls: callsOf.get(l.id) ?? 0, lastContact: extras.get(l.id)?.lastContactAt ?? null, created: l.createdAt,
    };
  });
  // Two open ones at one company look the same by name: there each says what it is about.
  const open = new Set(rows.filter((r) => !isClosed(r)).map((r) => r.id));
  for (const same of Map.groupBy(leads.filter((l) => l.companyId != null && open.has(l.id)), (l) => l.companyId).values()) {
    if (same.length > 1) for (const l of same) rows.find((r) => r.id === l.id)!.title = titleOf(l);
  }
  return { rows, total };
}
