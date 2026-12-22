import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { REPLY_CONFIRMED_EVENT, type LostReason } from "./lifecycle";

// Replies that wait for a check (Áron 2026-12-22): Explee also reports "he no longer works here" as a reply.
// Only "hot_lead" goes straight to the call list; any other reply is a lead a person has to look at first.
// Waiting is DERIVED, not stored: an untouched Explee lead whose reply was never hot. The decision is a
// lead_status_history row (or the lost close), which the sync never writes over, so it cannot be undone by a sync.
// Second kind (2026-12-22): a new no on a lead we already have, in any stage. The sync never closes such a lead and does not
// leave it callable either: it notes which no it asks about (`askNo`), touches nothing else, and a person decides.

export const HOT_INTENT = "hot_lead";
/** History the system writes by itself. Any other event means somebody already worked on the lead. */
const SYSTEM_EVENTS = ["lead_created", "sla_missed"];
/** Explee intents that mean "do not call": never hot, whatever they said before. Unsubscribe also lands on the suppression list. */
export const NEGATIVE_INTENTS: ReadonlySet<string> = new Set(["not_interested", "unsubscribe"]);

type Client = Pick<Prisma.TransactionClient, "lead" | "interaction" | "task" | "auditLog">;
/** `no`: waits because of a no on a lead we already had; the call id of that mail. */
export interface HeldReply { id: number; companyId: number | null; assignedToId: number | null; intent: string | null; status: string | null; no?: string }
/** The no we ask about, and the newest history row at that moment: a decision is a later row. */
export interface AskedNo { key: string; after: number }
/** History that answers the question: "Igen, lead", or any move by a person into or out of lost. */
const NO_ANSWERED = { actorUserId: { not: null }, OR: [{ event: REPLY_CONFIRMED_EVENT }, { toStatus: "lost" }, { fromStatus: "lost" }] } satisfies Prisma.LeadStatusHistoryWhereInput;

/**
 * The one rule for "hot", for the sync and for every list. `hot` = Explee's hot list has them, or an earlier sync found
 * them hot: once hot, always a lead, so a later "new address" mail does not take them off the call list. Only a no does,
 * and after a no (`saidNo`, kept through every later neutral mail) only a new hot reply counts, not the old signs.
 */
export const isHot = (e: ExpleeState): boolean => !e.saidNo && (e.intent === HOT_INTENT || e.hot || Boolean(e.whyHot?.trim()));

export interface ExpleeState { intent: string | null; hot: boolean; whyHot: string | null; saidNo: boolean; hotAt?: number; noAt?: number; askNo?: AskedNo | null; askedNos?: string[]; mails?: string[] }

/**
 * What the last sync saved on the lead. `hotAt`, `noAt`: when they last wrote it in any campaign (ms, 0 = not known).
 * `askNo`: the no a person has to decide on; `askedNos`: every one asked about so far, so none is asked twice.
 * `mails`: call ids of replies that counted for this lead but are saved on another lead of the same person.
 */
export function readExplee(customFields: unknown): ExpleeState {
  const e = (customFields as { explee?: { [k in keyof ExpleeState]?: unknown } } | null)?.explee;
  const intent = typeof e?.intent === "string" ? e.intent : null;
  return {
    intent,
    hot: e?.hot === true,
    whyHot: typeof e?.whyHot === "string" ? e.whyHot : null,
    saidNo: typeof e?.saidNo === "boolean" ? e.saidNo : NEGATIVE_INTENTS.has(intent ?? ""),
    hotAt: Number(e?.hotAt) || 0,
    noAt: Number(e?.noAt) || 0,
    askNo: (e?.askNo as AskedNo | null | undefined) ?? null,
    askedNos: Array.isArray(e?.askedNos) ? (e.askedNos as string[]) : [],
    mails: Array.isArray(e?.mails) ? (e.mails as string[]) : [],
  };
}

/** A lead's own touches and the replies that counted for it but are saved on another lead of the same person. */
export const leadTouches = (lead: { id: number; customFields: unknown }): Prisma.InteractionWhereInput[] => {
  const { mails = [] } = readExplee(lead.customFields);
  return [{ leadId: lead.id }, ...(mails.length ? [{ callId: { in: mails } }] : [])];
};

/** Uncached, for a check inside a transaction (`leadId`) or a job. */
export async function findHeldReplies(client: Client, tenantId: number, leadId?: number): Promise<HeldReply[]> {
  const nos = await findAskedNos(client, tenantId, leadId);
  const asked = new Set(nos.map((h) => h.id));
  return [...nos, ...(await findUncheckedReplies(client, tenantId, leadId)).filter((h) => !asked.has(h.id))];
}

/** Open leads in any stage with a no nobody has decided on yet. */
async function findAskedNos(client: Client, tenantId: number, leadId?: number): Promise<HeldReply[]> {
  const rows = await client.lead.findMany({
    where: {
      tenantId, ...(leadId != null ? { id: leadId } : {}), outcome: "open", convertedDealId: null,
      customFields: { path: ["explee", "askNo", "key"], string_starts_with: "" }, // = there is one
    },
    select: {
      id: true, assignedToId: true, companyId: true, status: true, customFields: true,
      statusHistory: { where: NO_ANSWERED, orderBy: { id: "desc" }, take: 1, select: { id: true } },
    },
    orderBy: { id: "desc" },
  });
  return rows.flatMap((r) => {
    const { askNo, intent } = readExplee(r.customFields);
    if (!askNo || (r.statusHistory[0]?.id ?? 0) > askNo.after) return [];
    return [{ id: r.id, companyId: r.companyId, assignedToId: r.assignedToId, intent, status: r.status, no: askNo.key }];
  });
}

async function findUncheckedReplies(client: Client, tenantId: number, leadId?: number): Promise<HeldReply[]> {
  const rows = await client.lead.findMany({
    where: {
      tenantId, ...(leadId != null ? { id: leadId } : {}),
      sourceApp: "explee", status: "new", outcome: "open", convertedDealId: null, attempts: 0,
      statusHistory: { none: { event: { notIn: SYSTEM_EVENTS } } },
      interactions: { none: { type: "call" } },
      tasks: { none: { OR: [{ type: "meeting" }, { type: "call", status: "done" }, { setMembership: { has: CALLBACK_TAG } }] } },
    },
    select: { id: true, assignedToId: true, customFields: true, companyId: true, createdAt: true, contact: { select: { personId: true } },
      statusHistory: { where: { event: "lead_created" }, select: { id: true }, take: 1 },
    },
    orderBy: { id: "desc" },
  });
  // The intent is read here, not in SQL: a missing JSON key is NULL there, and NOT (NULL) would lose the lead from both lists.
  const waiting = rows.filter((r) => !isHot(readExplee(r.customFields)));
  if (waiting.length === 0) return [];
  const touched = await workedOn(client, tenantId, waiting);
  return waiting.filter((r) => !touched.has(r.id)).map((r) => ({ id: r.id, companyId: r.companyId, assignedToId: r.assignedToId, intent: readExplee(r.customFields).intent, status: "new" }));
}

type Waiting = { id: number; companyId: number | null; createdAt: Date; contact: { personId: number | null } | null; statusHistory: { id: number }[] };

/** Work by a person that leaves no mark on the lead itself: a call logged on their company or person page, or an edited call task. */
async function workedOn(client: Client, tenantId: number, leads: Waiting[]): Promise<Set<number>> {
  const ids = (xs: (number | null | undefined)[]) => [...new Set(xs.filter((x): x is number => x != null))];
  // The form saves whole minutes: a call logged in the minute the lead came in still counts.
  const since = (l: Waiting) => Math.floor(l.createdAt.getTime() / 60_000) * 60_000;
  // A company call may be about anybody there. It counts only for a lead whose first call was already set up: a new reply
  // has none, so ending its waiting would leave nothing but a late alarm.
  const companyOf = (l: Waiting) => (l.statusHistory.length > 0 ? l.companyId : null);
  const calls = await client.interaction.findMany({
    where: {
      // A call logged on another lead of the same company is about that one.
      tenantId, type: "call", userId: { not: null }, leadId: null,
      occurredAt: { gte: new Date(Math.min(...leads.map(since))) },
      OR: [{ companyId: { in: ids(leads.map(companyOf)) } }, { personId: { in: ids(leads.map((l) => l.contact?.personId)) } }],
    },
    select: { companyId: true, personId: true, occurredAt: true },
  });
  const touched = new Set(leads.filter((l) => calls.some((c) =>
    c.occurredAt.getTime() >= since(l)
    && ((c.companyId != null && c.companyId === companyOf(l)) || (c.personId != null && c.personId === l.contact?.personId)),
  )).map((l) => l.id));

  const tasks = await client.task.findMany({
    where: { tenantId, leadId: { in: leads.map((l) => l.id) }, type: "call", status: { in: ["created", "in_progress"] } },
    select: { id: true, leadId: true },
  });
  if (tasks.length === 0) return touched;
  // Any edit by a person counts: the form always sends the date, and the audit row cannot tell a kept one from a new one.
  const edits = await client.auditLog.findMany({
    where: { tenantId, entityType: "task", entityId: { in: tasks.map((t) => t.id) }, action: "update", actorUserId: { not: null } },
    select: { entityId: true },
  });
  const edited = new Set(edits.map((e) => e.entityId));
  for (const t of tasks) if (t.leadId != null && edited.has(t.id)) touched.add(t.leadId);
  return touched;
}

/** One read per page render, however many lists on it ask. */
export const heldReplies = cache((tenantId: number) => findHeldReplies(db, tenantId));
export const heldLeadIds = async (tenantId: number): Promise<number[]> => (await heldReplies(tenantId)).map((h) => h.id);

/** Nobody mails or calls a company while one of its leads waits, even if it has another open lead. */
export const heldCompanyIds = async (client: Client, tenantId: number): Promise<number[]> =>
  [...new Set((await findHeldReplies(client, tenantId)).flatMap((h) => (h.companyId != null ? [h.companyId] : [])))];

/** Every task except the calls and e-mails of leads that wait for a check. One filter for lists and counts. Use inside AND: it is an OR. */
export function notHeldContact(held: number[]): Prisma.TaskWhereInput {
  // Spelled out for NULLs: NOT IN alone drops tasks with no lead or no type.
  return held.length === 0 ? {} : { OR: [{ leadId: null }, { leadId: { notIn: held } }, { type: null }, { type: { notIn: ["call", "email"] } }] };
}

/** "It is not a lead": the closing reason that fits what they wrote. */
export const dismissReason = (intent: string | null, no = false): LostReason =>
  no ? "no_need" : intent === "recipient_gone" || intent === "email_changed" ? "invalid_contact" : "unqualified";

// "ezt írta" alone is an ordinary sentence; the head of a quoted mail has a colon or a date in brackets after it.
const QUOTE_START =
  /^(?:>|-{3,}|_{3,}|On .{5,200}(?:\n.{0,100})?wrote:|.*(?:írta:|ezt írta\s*\((?:időpont|dátum|\d)|wrote:|Eredeti üzenet|Original Message)|(?:From|Feladó): ).*$/m;

/** What the person wrote, without the quoted mail under it (which is ours, with our own phone number). */
export const ownText = (body: string): string => body.replace(/\r\n/g, "\n").split(QUOTE_START)[0].trim();

const REPLY_MAX = 600;
/** For the screen. Notes are "subject, blank line, body": a "Re:" subject says nothing, so it goes. */
export function replyText(notes: string | null | undefined): string | null {
  const body = (notes ?? "").replace(/\r\n/g, "\n").replace(/^(?:re|aw|vá|válasz|fwd?)\s*:.*(?:\n+|$)/i, "").trim();
  // Written under the quote instead of above it: better the whole mail than nothing.
  const text = (ownText(body) || body).replace(/\n{3,}/g, "\n\n");
  if (!text) return null;
  return text.length <= REPLY_MAX ? text : `${text.slice(0, REPLY_MAX).trimEnd()}…`;
}
