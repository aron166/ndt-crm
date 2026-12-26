import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getLeadExtras } from "@/lib/leads/board";
import { openChecks } from "@/lib/leads/do-not-call";
import { contradicts, PAUSED } from "@/lib/leads/kinds";
import { stepDues } from "@/lib/leads/step-due";
import { withMain } from "@/lib/opportunities/main-contact";
import { lostReasonLabel, OFFER_TYPE_LABEL, offerTypeOf } from "@/lib/leads/lifecycle";
import { QUEUE_SELECT, toQueueRow } from "../queue/queue-data";
import { sourceLabel, type LeadRow, type TableQuery } from "./rows";
import { standings } from "@/lib/opportunities/standing";
import { titleOf, topicOf } from "@/lib/opportunities/title";

/** Over, and stage and outcome agree on it. */
const OVER: Prisma.LeadWhereInput = { OR: [{ status: "lost", outcome: "lost" }, { status: "won", outcome: "won" }, { status: "ordered", outcome: { notIn: ["won", "lost"] } }] };
/** Everything else: what is open, and what a person has to look at. Written out, because NOT would leave out the ones without a stage. */
const LIVE: Prisma.LeadWhereInput = { OR: [
  { status: null }, { status: { notIn: ["won", "lost", "ordered"] } },
  { status: "lost", outcome: { not: "lost" } }, { status: "won", outcome: { not: "won" } }, { status: "ordered", outcome: { in: ["won", "lost"] } },
] };

/**
 * The opportunities of the business as rows, newest first. "open" holds every one that is not over, however many there are; "closed"
 * the rest. Nothing is ever cut off.
 */
// ponytail: the closed ones are filtered in memory (accents, phone numbers, the stage read from offers and history), so a page
// that shows or searches them reads them all. Right for some thousands; past that the filters move into SQL.
export async function loadLeadRows(tenantId: number, which: "open" | "closed" | "all" = "all"): Promise<{ rows: LeadRow[] }> {
  const leads = (await db.lead.findMany({
    where: { tenantId, ...(which === "open" ? LIVE : which === "closed" ? OVER : {}) },
    select: {
      ...QUEUE_SELECT, outcome: true, recallDate: true, source: true, channel: true, campaign: true, estimatedValue: true, offerType: true, intent: true, createdAt: true, closedAt: true, convertedAt: true, lostReason: true,
      companyId: true, assignedToId: true, assignedTo: { select: { name: true } },
      contact: { select: { personId: true, phone: true, role: true, person: { select: { firstName: true, lastName: true, phone: true } } } },
    },
    orderBy: { id: "desc" },
  })).map(withMain);
  const ids = leads.map((l) => l.id);
  const [checks, extras, calls, standing, dueOf] = await Promise.all([
    openChecks(tenantId),
    getLeadExtras(tenantId, leads.map((l) => ({ id: l.id, companyId: l.companyId, personId: l.contact?.personId ?? null, createdAt: l.createdAt }))),
    db.interaction.groupBy({ by: ["leadId"], where: { tenantId, leadId: { in: ids }, type: "call", supersededBy: { none: {} } }, _count: { _all: true } }),
    standings(tenantId, leads), stepDues(tenantId),
  ]);
  const callsOf = new Map(calls.map((c) => [c.leadId, c._count._all]));
  const rows = leads.map((l): LeadRow => {
    const base = toQueueRow(l);
    const check = checks.find((c) => c.id === l.id);
    const { kind, offer } = standing.get(l.id)!;
    // Without a company and a person it goes by its subject: then that is not said twice.
    const nameless = base.name === l.subject, title = topicOf(titleOf(l));
    return {
      id: l.id, name: nameless ? topicOf(base.name) ?? base.name : base.name, person: base.personName === base.name ? null : base.personName, town: base.town, phone: base.phone,
      kind, status: l.status, tier: l.tier, paused: l.status === PAUSED && l.outcome === "open",
      pausedUntil: l.status === PAUSED && l.outcome === "open" ? l.recallDate : null, title: nameless ? null : title,
      conflict: contradicts(l), held: check != null && check.proposalId == null, saidNo: check?.proposalId != null,
      wants: l.offerType || l.intent ? OFFER_TYPE_LABEL[offerTypeOf(l)] : null,
      nextAction: check ? null : l.nextAction, nextDue: check ? null : dueOf(l),
      source: sourceLabel(l.source, l.channel), campaign: l.campaign,
      value: offer ?? (l.estimatedValue != null ? Number(l.estimatedValue) : null), offered: offer != null,
      ownerId: l.assignedToId, owner: l.assignedTo?.name ?? null,
      calls: callsOf.get(l.id) ?? 0, lastContact: extras.get(l.id)?.lastContactAt ?? null, created: l.createdAt,
      closed: l.closedAt ?? l.convertedAt, lostReason: kind === "lost" && l.lostReason ? lostReasonLabel(l.lostReason) : null,
    };
  });
  return { rows };
}

/** How many are over, by what the selects ask for: a page that does not show them need not read them to say their number. */
export async function closedTally(tenantId: number): Promise<{ (query: Pick<TableQuery, "source" | "owner" | "tier">): number; sources: string[] }> {
  const groups = await db.lead.groupBy({ by: ["source", "channel", "assignedToId", "tier"], where: { tenantId, ...OVER }, _count: { _all: true } });
  const count = (q: Pick<TableQuery, "source" | "owner" | "tier">) => groups.reduce((n, g) => n + (
    (!q.source || sourceLabel(g.source, g.channel) === q.source) && (!q.owner || String(g.assignedToId ?? "none") === q.owner) && (!q.tier || g.tier === q.tier) ? g._count._all : 0), 0);
  return Object.assign(count, { sources: [...new Set(groups.map((g) => sourceLabel(g.source, g.channel)))] });
}
