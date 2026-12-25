import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { resolveDemoHost } from "@/lib/booking/queries";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { splitAddresses, suppressionKey } from "@/lib/suppression/match";
import { asActor } from "./actor-stamp";
import { findTransition, planTransition, slaDeadline } from "./lifecycle";
import { SWEEP_SELECT, reopenOnHotReply, startHeldReply, who } from "./lifecycle-sweep";
import { getLeadTransitions } from "./queries";
import { findHeldReplies, readExplee } from "./reply-check";
import { LIFECYCLE_TASK_TAG, writeLeadTransition } from "./service";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

// A clear reply is about the person, not about one row: it counts for every open lead with their address. After a yes
// exactly one of those leads gets a call, so nobody is called twice and nobody who asked for a call is forgotten.

export const REPLY_LEAD = {
  id: true, companyId: true, customFields: true, source: true, outcome: true, convertedDealId: true, sourceApp: true, createdAt: true, closedAt: true, statusEnteredAt: true,
  people: MAIN_PERSON, contact: { select: { personId: true, email: true, person: { select: { email: true } } } },
} satisfies Prisma.LeadSelect;
export type ReplyLead = Prisma.LeadGetPayload<{ select: typeof REPLY_LEAD }>;

export const isOpen = (l: Pick<ReplyLead, "outcome" | "convertedDealId">) => l.outcome === "open" && !l.convertedDealId;
export const addressesOf = (l: ReplyLead | null) =>
  splitAddresses(l?.contact?.email, l?.contact?.person?.email).filter((a) => a.includes("@"));

/** Every open lead of whoever has one of these addresses, however it was typed there, the newest first. */
export async function openLeadsWithAddress(tenantId: number, addresses: string[]): Promise<ReplyLead[]> {
  const keys = new Set(addresses.map(suppressionKey));
  if (keys.size === 0) return [];
  // The database narrows it to the domain, the key decides: tags, dots and several addresses in a field are not for SQL.
  const domains = [...keys].map((k) => k.slice(k.lastIndexOf("@"))).flatMap((d) => (d === "@gmail.com" ? [d, "@googlemail.com"] : [d]));
  const at = domains.map((d) => ({ email: { contains: d, mode: "insensitive" as const } }));
  const rows = (await db.lead.findMany({
    where: { tenantId, outcome: "open", convertedDealId: null, OR: [{ contact: { OR: at } }, { people: { some: { isMain: true, person: { OR: at } } } }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: REPLY_LEAD,
  })).map(withMain);
  return rows.filter((l) => addressesOf(l).some((a) => keys.has(suppressionKey(a))));
}

/** Closed leads with exactly this address: a looser match would save a new person's reply where nobody looks. */
export async function closedLeadsWithAddress(tenantId: number, email: string | null): Promise<ReplyLead[]> {
  if (!email) return [];
  const same = { email: { equals: email, mode: "insensitive" as const } };
  const rows = (await db.lead.findMany({
    where: { tenantId, OR: [{ contact: same }, { people: { some: { isMain: true, person: same } } }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: REPLY_LEAD,
  })).map(withMain);
  return rows.filter((l) => !isOpen(l));
}

const OPEN_TASK = ["created", "not_started", "in_progress"];
const REPLY_CALL = "Bejövő válasz: hívd vissza"; // the lifecycle's own words for this call

/** `seenUntil`: the last sync (ms), so a reply from after it was in front of nobody yet. */
export interface HotReply { hotAt: number; noAt: number; words: string | null; seenUntil: number }

/**
 * They want to be called. Of their open leads the one that is called: one that has such a call already, the thread's own, the
 * one a person worked on last, and one still waiting for its first check only when there is no other. None open: the lead the
 * sync itself (or a "Nem lead") closed opens again. Closed by a person, or a customer: that stands, and the owner gets the call if the reply came after it.
 */
export async function callOnHotReply(
  tenantId: number, open: ReplyLead[], closed: ReplyLead[], ownId: number | null, agentId: string, reply: HotReply, now: Date = new Date(),
): Promise<number | null> {
  const ids = open.map((l) => l.id);
  const [calls, moves, touches, waiting] = ids.length === 0 ? [[], [], [], []] : await Promise.all([
    db.task.findMany({ where: { tenantId, leadId: { in: ids }, type: "call", status: { in: OPEN_TASK }, dueDate: { lte: slaDeadline(now) } }, select: { leadId: true } }),
    db.leadStatusHistory.findMany({ where: { tenantId, leadId: { in: ids }, actorUserId: { not: null } }, select: { leadId: true, at: true } }),
    db.interaction.findMany({ where: { tenantId, leadId: { in: ids }, userId: { not: null } }, select: { leadId: true, occurredAt: true } }),
    Promise.all(ids.map(async (id) => ((await findHeldReplies(db, tenantId, id)).length > 0 ? id : 0))),
  ]);
  const waits = new Set<number>(waiting);
  const worked = (id: number) => Math.max(0, ...moves.filter((m) => m.leadId === id).map((m) => m.at.getTime()), ...touches.filter((t) => t.leadId === id).map((t) => t.occurredAt.getTime()));
  const rank = (id: number) => (!waits.has(id) && calls.some((c) => c.leadId === id) ? 0 : id === ownId ? 1 : waits.has(id) ? 3 : 2);
  for (const id of [...ids].sort((a, b) => rank(a) - rank(b) || worked(b) - worked(a))) {
    if (waits.has(id)) await startHeldReply(tenantId, id, { userId: null, agentId }, now);
    if (await callNow(tenantId, id, agentId, reply.words, now, true)) return id;
  }
  for (const l of closed) {
    const no = readExplee(l.customFields).noAt;
    if (await reopenOnHotReply(tenantId, l.id, agentId, { hotAt: reply.hotAt, noAt: no ? Math.max(no, reply.noAt) : 0 })) return l.id;
  }
  // Closed after this reply, with the reply already in the CRM: whoever closed it had it in front of them. Not when no sync had
  // brought it yet, or when it was closed while we were reading (`open`).
  const closedAt = (l: ReplyLead) => Math.max(l.closedAt?.getTime() ?? 0, l.statusEnteredAt?.getTime() ?? 0);
  const tell = open[0] ?? closed.find((l) => reply.hotAt > Math.min(closedAt(l), reply.seenUntil));
  if (tell) await callNow(tenantId, tell.id, agentId, reply.words, now, false);
  return null;
}

/** One call on this lead, due by the first-call deadline. False when the lead is not open (any more), if it has to be. */
async function callNow(tenantId: number, leadId: number, agentId: string, words: string | null, now: Date, mustBeOpen: boolean): Promise<boolean> {
  const defaultOwner = await resolveDemoHost(tenantId, "peter");
  const table = await getLeadTransitions(tenantId);
  const due = slaDeadline(now);
  return asActor({ userId: null, agentId }, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${tenantId} FOR UPDATE`;
    const lead = withMain(await tx.lead.findFirst({ where: { id: leadId, tenantId, ...(mustBeOpen ? { outcome: "open", convertedDealId: null } : {}) }, select: SWEEP_SELECT }));
    if (!lead) return false;
    const ownerId = lead.assignedToId ?? defaultOwner;
    if (mustBeOpen && lead.status === "recall") {
      const t = findTransition(table, "recall", "inbound_received");
      const plan = t && planTransition(lead, t, { ownerId: ownerId ?? undefined }, now);
      if (!t || !plan || "error" in plan) throw new Error(`recall wake refused: ${plan && "error" in plan ? plan.error : "no transition"}`);
      // The stage only: its call is made below, by the same rule as anywhere else.
      await writeLeadTransition(tx, {
        leadId, tenantId, fromStatus: "recall", transition: t, plan: { ...plan, tasks: [] }, companyId: lead.companyId,
        personId: lead.contact?.personId ?? null, who: who(lead), actorUserId: null, actorAgentId: agentId, now,
      });
    }
    const calls = await tx.task.findMany({
      where: { tenantId, leadId, type: "call", status: { in: OPEN_TASK } }, orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      select: { id: true, title: true, dueDate: true, setMembership: true },
    });
    if (calls.some((c) => c.dueDate && c.dueDate <= due)) return true;
    // A date a person gave may be one the customer agreed: it stays, and the new call comes beside it.
    const byPerson = new Set((await tx.auditLog.findMany({
      where: { tenantId, entityType: "task", entityId: { in: calls.map((c) => c.id) }, actorUserId: { not: null } }, select: { entityId: true },
    })).map((a) => a.entityId));
    const agreed = (c: (typeof calls)[number]) => c.dueDate != null
      && (c.setMembership?.includes(CALLBACK_TAG) || (!c.setMembership?.includes(LIFECYCLE_TASK_TAG) && c.title.startsWith("Visszahívás")) || byPerson.has(c.id));
    const later = calls.find((c) => !agreed(c));
    if (later) await tx.task.updateMany({ where: { id: later.id, tenantId }, data: { dueDate: due } });
    else {
      await tx.task.create({
        data: {
          tenantId, leadId, companyId: lead.companyId, personId: lead.contact?.personId ?? null, assignedToId: ownerId,
          title: `${REPLY_CALL}: ${who(lead)}`, description: words, type: "call", category: "revenue_generating", status: "created", dueDate: due, setMembership: [LIFECYCLE_TASK_TAG],
        },
      });
    }
    // A closed lead stays as it is: only the call is new.
    if (mustBeOpen) await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { assignedToId: ownerId, nextAction: REPLY_CALL, nextDue: due } });
    return true;
  });
}
