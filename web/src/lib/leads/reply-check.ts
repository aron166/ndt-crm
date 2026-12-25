import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import type { LostReason } from "./lifecycle";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

// Replies that wait for a check (Áron 2026-12-22): Explee also reports "he no longer works here" as a reply.
// Only "hot_lead" goes straight to the call list; any other reply is a lead a person has to look at first.
// Waiting is DERIVED, not stored: an untouched Explee lead whose reply was never hot. The decision is a
// lead_status_history row (or the lost close), which the sync never writes over, so it cannot be undone by a sync.

export const HOT_INTENT = "hot_lead";
/** History the system writes by itself. Any other event means somebody already worked on the lead. */
const SYSTEM_EVENTS = ["lead_created", "sla_missed"];
/** Explee intents that mean "do not call": never hot, whatever they said before. Unsubscribe also lands on the suppression list. */
export const NEGATIVE_INTENTS: ReadonlySet<string> = new Set(["not_interested", "unsubscribe"]);

type Client = Pick<Prisma.TransactionClient, "lead" | "interaction" | "task" | "auditLog">;
export interface HeldReply { id: number; assignedToId: number | null; intent: string | null }

/**
 * The one rule for "hot", for the sync and for every list. `hot` = Explee's hot list has them, or an earlier sync found
 * them hot: once hot, always a lead, so a later "new address" mail does not take them off the call list. Only a no does,
 * and after a no (`saidNo`, kept through every later neutral mail) only a new hot reply counts, not the old signs.
 */
export const isHot = (e: ExpleeState): boolean => !e.saidNo && !e.elsewhere && (e.intent === HOT_INTENT || e.hot || Boolean(e.whyHot?.trim()));

/**
 * `hotAt`, `noAt`: when they last wrote it, in any campaign (ms, 0 = not known). `elsewhere`: they turned hot, and another
 * lead of theirs got the call, so this one still waits for its check.
 */
export interface ExpleeState { intent: string | null; hot: boolean; whyHot: string | null; saidNo: boolean; hotAt?: number; noAt?: number; elsewhere?: boolean }

/** What the last sync saved on the lead. */
export function readExplee(customFields: unknown): ExpleeState {
  const e = (customFields as { explee?: { [k in keyof ExpleeState]?: unknown } } | null)?.explee;
  const intent = typeof e?.intent === "string" ? e.intent : null;
  const ms = (v: unknown) => (typeof v === "number" ? v : 0);
  const saidNo = e?.saidNo === true || NEGATIVE_INTENTS.has(intent ?? "");
  // Saved before we kept the time of a no: it was there at that sync, so it is not newer than that.
  const syncedAt = (e as { syncedAt?: unknown } | undefined)?.syncedAt;
  const noBy = saidNo && typeof syncedAt === "string" ? Date.parse(syncedAt) || 0 : 0;
  return {
    intent,
    hot: e?.hot === true,
    whyHot: typeof e?.whyHot === "string" ? e.whyHot : null,
    saidNo,
    hotAt: ms(e?.hotAt), noAt: ms(e?.noAt) || noBy, elsewhere: e?.elsewhere === true,
  };
}

/** Uncached, for a check inside a transaction (`leadId`) or a job. */
export async function findHeldReplies(client: Client, tenantId: number, leadId?: number): Promise<HeldReply[]> {
  const rows = (await client.lead.findMany({
    where: {
      tenantId, ...(leadId != null ? { id: leadId } : {}),
      sourceApp: "explee", status: "new", outcome: "open", convertedDealId: null, attempts: 0,
      statusHistory: { none: { event: { notIn: SYSTEM_EVENTS } } },
      interactions: { none: { type: "call" } },
      tasks: { none: { OR: [{ type: "meeting" }, { type: "call", status: "done" }, { setMembership: { has: CALLBACK_TAG } }] } },
    },
    select: { id: true, assignedToId: true, customFields: true, companyId: true, createdAt: true, people: MAIN_PERSON, contact: { select: { personId: true } },
      statusHistory: { where: { event: "lead_created" }, select: { id: true }, take: 1 },
    },
    orderBy: { id: "desc" },
  })).map(withMain);
  // The intent is read here, not in SQL: a missing JSON key is NULL there, and NOT (NULL) would lose the lead from both lists.
  const waiting = rows.filter((r) => !isHot(readExplee(r.customFields)));
  if (waiting.length === 0) return [];
  const touched = await workedOn(client, tenantId, waiting);
  return waiting.filter((r) => !touched.has(r.id)).map((r) => ({ id: r.id, assignedToId: r.assignedToId, intent: readExplee(r.customFields).intent }));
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
  // Any edit by a person counts, also one that kept the date: they had the call open and looked at it.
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

/** Every task except the calls and e-mails of leads that wait for a check; meetings stay. Use inside AND: it is an OR. */
export function notHeldContact(held: number[]): Prisma.TaskWhereInput {
  // Spelled out for NULLs: NOT IN alone drops tasks with no lead or no type.
  return held.length === 0 ? {} : { OR: [{ leadId: null }, { leadId: { notIn: held } }, { type: null }, { type: { notIn: ["call", "email"] } }] };
}

/** "It is not a lead": the closing reason that fits what they wrote. */
export const dismissReason = (intent: string | null): LostReason =>
  intent === "recipient_gone" || intent === "email_changed" ? "invalid_contact" : NEGATIVE_INTENTS.has(intent ?? "") ? "no_need" : "unqualified";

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
