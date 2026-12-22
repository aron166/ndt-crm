import { db } from "@/lib/db";
import { getLeadExtras } from "@/lib/leads/board";
import { heldLeadIds } from "@/lib/leads/reply-check";
import { proposedLeadIds } from "@/lib/leads/proposals";
import { contradicts, kindOf, workDone } from "@/lib/leads/kinds";
import { OFFER_TYPE_LABEL, offerTypeOf } from "@/lib/leads/lifecycle";
import { QUEUE_SELECT, toQueueRow } from "../queue/queue-data";
import { sourceLabel, type LeadRow } from "./rows";

// ponytail: every lead of the business in one read, filtered in memory. Right for hundreds; past the cap the page says so
// and the filters move into SQL.
export const LEAD_CAP = 1000;

export async function loadLeadRows(tenantId: number): Promise<{ rows: LeadRow[]; total: number }> {
  const leads = await db.lead.findMany({
    where: { tenantId },
    select: {
      ...QUEUE_SELECT, outcome: true, source: true, channel: true, campaign: true, estimatedValue: true, offerType: true, intent: true, createdAt: true,
      companyId: true, assignedToId: true, assignedTo: { select: { name: true } },
      contact: { select: { personId: true, phone: true, role: true, person: { select: { firstName: true, lastName: true, phone: true } } } },
    },
    orderBy: { id: "desc" }, take: LEAD_CAP,
  });
  const ids = leads.map((l) => l.id);
  const [total, held, extras, calls, quotes, history, proposed] = await Promise.all([
    leads.length < LEAD_CAP ? leads.length : db.lead.count({ where: { tenantId } }),
    heldLeadIds(tenantId),
    getLeadExtras(tenantId, leads.map((l) => ({ id: l.id, companyId: l.companyId, personId: l.contact?.personId ?? null, createdAt: l.createdAt }))),
    db.interaction.groupBy({ by: ["leadId"], where: { tenantId, leadId: { in: ids }, type: "call", supersededBy: { none: {} } }, _count: { _all: true } }),
    db.quote.findMany({ where: { tenantId, leadId: { in: ids }, status: { in: ["sent", "accepted"] } }, select: { leadId: true, netAmount: true }, orderBy: { id: "asc" } }),
    db.leadStatusHistory.findMany({
      where: { tenantId, leadId: { in: leads.filter((l) => l.status === "ordered").map((l) => l.id) } },
      select: { leadId: true, fromStatus: true, toStatus: true, event: true, at: true },
    }),
    proposedLeadIds(tenantId),
  ]);
  const callsOf = new Map(calls.map((c) => [c.leadId, c._count._all]));
  const offerOf = new Map(quotes.map((o) => [o.leadId, o.netAmount == null ? null : Number(o.netAmount)])); // the newest wins

  const rows = leads.map((l): LeadRow => {
    const base = toQueueRow(l);
    const isHeld = held.includes(l.id);
    const offer = offerOf.get(l.id) ?? null;
    return {
      id: l.id, name: base.name, person: base.personName === base.name ? null : base.personName, town: base.town, phone: base.phone,
      kind: kindOf({ status: l.status, outcome: l.outcome, offerOut: offerOf.has(l.id), workDone: workDone(history.filter((h) => h.leadId === l.id)) }),
      conflict: contradicts(l), held: isHeld, saidNo: !isHeld && proposed.has(l.id),
      wants: l.offerType || l.intent ? OFFER_TYPE_LABEL[offerTypeOf(l)] : null,
      nextAction: isHeld ? null : l.nextAction, nextDue: isHeld ? null : l.nextDue,
      source: sourceLabel(l.source, l.channel), campaign: l.campaign,
      value: offer ?? (l.estimatedValue != null ? Number(l.estimatedValue) : null), offered: offer != null,
      ownerId: l.assignedToId, owner: l.assignedTo?.name ?? null,
      calls: callsOf.get(l.id) ?? 0, lastContact: extras.get(l.id)?.lastContactAt ?? null, created: l.createdAt,
    };
  });
  return { rows, total };
}
