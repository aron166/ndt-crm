import { db } from "@/lib/db";
import { openChecks } from "@/lib/leads/do-not-call";
import { isClosed, KINDS, PAUSED, type Kind } from "@/lib/leads/kinds";
import { standings } from "@/lib/opportunities/standing";
import { titleOf, topicOf } from "@/lib/opportunities/title";
import { QUEUE_SELECT, toQueueRow } from "../leads/queue/queue-data";

/** An open opportunity, as far as the dashboard speaks of it. Read as the table on /leads reads it (leads/table/load.ts). */
export interface OpenLead { id: number; name: string; kind: Kind; value: number | null; nextAction: string | null; nextDue: Date | null; pausedUntil: Date | null; ownerId: number | null }

type Named = Parameters<typeof toQueueRow>[0];
/** Without a company and a person it goes by its subject. */
function nameOf(l: Named): string {
  const { name } = toQueueRow(l);
  return name === l.subject ? topicOf(name) ?? name : name;
}

const OVER = ["won", "ordered", "lost"];

/** Every open one, however many there are: a sum that leaves some out is wrong. `lately`: the newest enquiries since that day, whatever became of them. */
export async function readLeads(tenantId: number, since: Date, take: number): Promise<{ open: OpenLead[]; lately: { id: number; name: string; created: Date }[] }> {
  const [leads, checks] = await Promise.all([
    db.lead.findMany({
      where: { tenantId, OR: [{ outcome: { not: "lost" }, OR: [{ status: null }, { status: { notIn: OVER } }] }, { createdAt: { gte: since } }] },
      select: { ...QUEUE_SELECT, createdAt: true, outcome: true, recallDate: true, estimatedValue: true, assignedToId: true }, orderBy: { id: "desc" },
    }),
    openChecks(tenantId),
  ]);
  // Nobody calls these until somebody has looked at the reply.
  const held = new Set(checks.map((c) => c.id)), known = leads.filter((l) => l.outcome !== "lost" && !OVER.includes(l.status ?? "") && !held.has(l.id)), standing = await standings(tenantId, known);
  const open = known.flatMap((l): OpenLead[] => {
    const { kind, offer } = standing.get(l.id)!;
    if (isClosed({ kind })) return [];
    return [{
      id: l.id, name: nameOf(l), kind, value: offer ?? (l.estimatedValue != null ? Number(l.estimatedValue) : null), nextAction: l.nextAction, nextDue: l.nextDue,
      pausedUntil: l.status === PAUSED && l.outcome === "open" ? l.recallDate : null, ownerId: l.assignedToId,
    }];
  });
  const newest = leads.filter((l) => l.createdAt >= since).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, take);
  return { open, lately: newest.map((l) => ({ id: l.id, name: nameOf(l), created: l.createdAt })) };
}

const STAGES = KINDS.filter((kind) => !isClosed({ kind }));
export interface Pipeline { stages: { kind: Kind; count: number; value: number }[]; count: number; priced: number; sum: number }
/** PURE: what the open ones are worth, by stage. */
export function pipelineOf(leads: Pick<OpenLead, "kind" | "value">[]): Pipeline {
  const worth = (of: Pick<OpenLead, "value">[]) => of.reduce((n, l) => n + (l.value ?? 0), 0);
  return {
    stages: STAGES.map((kind) => { const at = leads.filter((l) => l.kind === kind); return { kind, count: at.length, value: worth(at) }; }),
    count: leads.length, priced: leads.filter((l) => l.value != null).length, sum: worth(leads),
  };
}
