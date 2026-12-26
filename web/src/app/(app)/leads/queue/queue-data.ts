import { budapestDay, isDayOnly } from "@/lib/day";
import { isLate } from "@/lib/due";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { SIDE_STAGES } from "@/lib/leads/lifecycle";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { answersFrom } from "@/lib/leads/qualification";
import { leadPhone } from "@/lib/leads/lead-phone";
import { familyFirst, fullName } from "@/lib/utils";
import { currentTenantId } from "@/lib/access/current";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

const QUEUE_LIMIT = 200;

export type GroupKey = "overdue" | "today" | "tomorrow" | "later" | "none" | "check";

export interface QueueRow {
  id: number;
  name: string;
  personName: string | null;
  role: string | null;
  town: string | null;
  phone: string | null;
  tier: string | null;
  attempts: number;
  nextAction: string | null;
  nextDue: Date | null;
  status: string | null;
  /** The reply waits for a check: listed, but nobody is to call yet. */
  held?: true;
}

export const GROUP_LABEL: Record<GroupKey, string> = {
  overdue: "Late", today: "Today", tomorrow: "Tomorrow", later: "Later", none: "No due date",
  check: "Waiting for a check",
};
const ORDER: GroupKey[] = ["overdue", "today", "tomorrow", "later", "none", "check"];

export { budapestDay, isDayOnly, isLate };

export function groupKey(nextDue: Date | null, now: Date): GroupKey {
  if (!nextDue) return "none";
  if (isLate(nextDue, now)) return "overdue";
  const diff = budapestDay(nextDue) - budapestDay(now);
  return diff <= 0 ? "today" : diff === 1 ? "tomorrow" : "later";
}

/** Pure: rows (already sorted) -> non-empty groups in urgency order. */
export function groupQueue<T extends { nextDue: Date | null; held?: true }>(
  rows: T[], now: Date,
): { key: GroupKey; label: string; rows: T[] }[] {
  const by = new Map<GroupKey, T[]>();
  for (const r of rows) {
    const k = r.held ? "check" : groupKey(r.nextDue, now);
    const arr = by.get(k);
    if (arr) arr.push(r); else by.set(k, [r]);
  }
  return ORDER.filter((k) => by.has(k)).map((k) => ({ key: k, label: GROUP_LABEL[k], rows: by.get(k)! }));
}

/** Pure: the one where shared by the queue rows and the queue total. null = everyone. */
export function queueWhere(assignedToId: number | null, tenantId: number) {
  return {
    tenantId, outcome: "open", convertedDealId: null,
    OR: [{ status: null }, { status: { notIn: [...SIDE_STAGES] } }],
    ...(assignedToId != null ? { assignedToId } : {}),
  };
}

export async function getQueueTotal(assignedToId: number | null) {
  const tenantId = await currentTenantId();
  return db.lead.count({ where: queueWhere(assignedToId, tenantId) });
}

/** What a queue row is built from. Shared by the queue and the Ma page. */
export const QUEUE_SELECT = {
  id: true, tier: true, attempts: true, nextAction: true, nextDue: true, status: true,
  subject: true, serviceInterest: true, qualification: true, customFields: true, sourceApp: true,
  company: { select: { name: true, city: true } },
  people: MAIN_PERSON,
  contact: {
    select: { phone: true, role: true, person: { select: { firstName: true, lastName: true, phone: true } } },
  },
} satisfies Prisma.LeadSelect;

type Named = { firstName: string; lastName: string };
const givenFirst = (p: Named) => fullName(p.firstName, p.lastName);

export function toQueueRow(lead: Prisma.LeadGetPayload<{ select: typeof QUEUE_SELECT }>, nameOf: (p: Named) => string | null = familyFirst): QueueRow {
  const l = withMain(lead);
  const cf = (l.customFields ?? {}) as Record<string, unknown>;
  const p = l.contact?.person;
  const personName = p ? nameOf(p) : (cf.contact_name as string | undefined) || null;
  return {
    id: l.id,
    name: l.company?.name || (personName && personName !== "-" ? personName : null) || l.subject || "Névtelen lead",
    personName: personName && personName !== "-" ? personName : null,
    role: l.contact?.role ?? null,
    town: answersFrom(l.qualification).location || l.company?.city || null,
    phone: leadPhone(l),
    tier: l.tier, attempts: l.attempts ?? 0, nextAction: l.nextAction, nextDue: l.nextDue, status: l.status,
  };
}

/** Served as GET /api/leads/queue (app key), so a person keeps the order it always had there. It passes the key's tenant and wants only who to call (`callsOnly`). */
export async function getQueueRows(assignedToId: number | null, tenantId: number, limit = QUEUE_LIMIT, callsOnly = false, stage?: Prisma.LeadWhereInput): Promise<QueueRow[]> {
  const held = await doNotCallIds(tenantId);
  const leads = await db.lead.findMany({
    where: { ...queueWhere(assignedToId, tenantId), ...(callsOnly ? { id: { notIn: held } } : {}), ...(stage ? { AND: [stage] } : {}) },
    select: QUEUE_SELECT,
    orderBy: [{ nextDue: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: limit,
  });
  return leads.map((l) => ({ ...toQueueRow(l, givenFirst), ...(held.includes(l.id) ? { held: true as const } : {}) }));
}
