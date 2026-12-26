import { en } from "@/lib/en";
import { interactionTypeLabel, interactionDirectionLabel } from "@/lib/interactions";
import { callOutcomeLabel } from "./outcomes";
import { sourceLabel } from "./sources";
import { INVOICE_SENT_EVENT } from "./next-move";
import { PAUSED } from "./kinds";
import { REPLY_CONFIRMED_EVENT, REPLY_DISMISSED_EVENT } from "./lifecycle";
import { formatDate } from "@/lib/utils";
import { DOCUMENT_TITLE, type DocumentKind } from "@/lib/documents/document";

// One history for the lead page: pure merge of everything dated, newest first.

type D = string | Date;
export type TimelineKind = "call" | "email" | "note" | "stage" | "booking" | "task" | "offer" | "document" | "form";

export interface TimelineItem {
  id: string;
  at: string;
  kind: TimelineKind;
  title: string;
  meta?: string;
  body?: string;
}

export interface TimelineInput {
  interactions: { id: number; type: string | null; direction: string | null; outcome: string | null; notes: string | null; occurredAt: D; user?: { name: string } | null }[];
  auditEntries: { id: number; occurredAt: D; changes: unknown }[];
  statusHistory: { id: number; fromStatus: string | null; toStatus: string; event: string; note?: string | null; at: D; actorUser?: { name: string } | null }[];
  tasks: { id: number; title: string; type: string | null; status: string; dueDate: D | null }[];
  offers: { id: number; quoteNumber: string; status: string; createdAt: D; sentAt: D | null; acceptedAt: D | null }[];
  documents: { id: number; kind: string; number: string; createdAt: D }[];
  lead: { message: string | null; receivedDate: D | null; createdAt: D };
  /** lead_events of kind "changed": who changed which field. */
  edits?: { id: number; at: D; changes: unknown; actorUserId: number | null; actorAgentId: string | null }[];
  users?: { id: number; name: string }[];
  /** Live stage labels (key -> label); a missing key shows the raw key. */
  stageLabels?: Record<string, string>;
}

const ms = (d: D) => new Date(d).getTime();
const iso = (d: D) => new Date(d).toISOString();
// Audit is written just after the status-history row in the same request.
const SAME_MOVE_MS = 60_000;

function stageTitle(from: string | null, to: string, labels: Record<string, string>): string {
  // A pause is not a stage: said as what it is.
  if (to === PAUSED) return "Paused";
  if (from === PAUSED && to !== "lost") return "Back from the pause";
  const l = (k: string) => labels[k] ?? k;
  return from && from !== to ? `Stage: ${en(l(from))} → ${en(l(to))}` : `Stage: ${en(l(to))}`;
}

// Fields a person cares about; the rest (stage, dates that move with it) has its own row or is upkeep.
const FIELD: Record<string, string> = {
assigned_to_id: "Owner", estimated_value: "Value", source: "Source", campaign: "Campaign", company_id: "Company", contact_id: "Contact",
  subject: "Subject", message: "Message", service_interest: "What they want", offer_type: "Offer type", lost_reason: "Lost reason", recall_date: "Pause",
};
const APP_NAME: Record<string, string> = { explee: "Explee", corvid: "Corvid", system: "System" };

/** "Owner: Péter → Áron", or just the field's name where the value is not kept in the log. */
export function editTitle(changes: unknown, users: { id: number; name: string }[]): string | null {
  const parts = Object.entries((changes ?? {}) as Record<string, { from?: unknown; to?: unknown }>).filter(([k]) => FIELD[k]).map(([k, c]) => {
    const show = (v: unknown) => v == null ? "none"
      : k === "assigned_to_id" ? users.find((u) => u.id === v)?.name ?? "unknown"
      : k === "source" ? sourceLabel(String(v), null)
      : k === "estimated_value" ? `${Number(v).toLocaleString("en-GB")} Ft` : String(v);
    if (k === "recall_date" && "to" in c) return typeof c.to === "string" ? `Paused until ${formatDate(c.to)}` : "Pause ended";
    const readable = ["assigned_to_id", "estimated_value", "source", "campaign"].includes(k) && "to" in c;
    return readable ? `${FIELD[k]}: ${show(c.from)} → ${show(c.to)}` : FIELD[k];
  });
  return parts.length ? parts.join(", ") : null;
}

function auditStage(changes: unknown): { from: string | null; to: string } | null {
  const c = changes as { before?: { status?: unknown }; after?: { status?: unknown } } | null;
  const to = c?.after?.status;
  if (typeof to !== "string") return null;
  const from = typeof c?.before?.status === "string" ? c.before.status : null;
  return from === to ? null : { from, to };
}

export function buildTimeline(input: TimelineInput): TimelineItem[] {
  const labels = input.stageLabels ?? {};
  const items: TimelineItem[] = [];

  for (const r of input.interactions) {
    const kind: TimelineKind = r.type === "call" ? "call" : r.type === "email" ? "email" : "note";
    const dir = interactionDirectionLabel(r.direction);
    const title = [en(interactionTypeLabel(r.type)), r.outcome && kind === "call" ? (r.outcome === "transcribed" ? "Transcript saved" : en(callOutcomeLabel(r.outcome))) : null].filter(Boolean).join(": ");
    items.push({ id: `i-${r.id}`, at: iso(r.occurredAt), kind, title, meta: [en(dir), r.user?.name].filter(Boolean).join(" · ") || undefined, body: r.notes?.trim() || undefined });
  }

  for (const h of input.statusHistory) {
    items.push({ id: `h-${h.id}`, at: iso(h.at), kind: "stage", title: h.event === INVOICE_SENT_EVENT ? "Invoice sent" : h.event === REPLY_CONFIRMED_EVENT ? "Checked: a lead" : h.event === REPLY_DISMISSED_EVENT ? "Checked: not a lead" : stageTitle(h.fromStatus, h.toStatus, labels), meta: h.actorUser?.name, ...(h.note ? { body: h.note } : {}) });
  }
  for (const a of input.auditEntries) {
    const st = auditStage(a.changes);
    if (!st) {
      // Non-stage change (owner, fields): one compact row, unless a status-history row already covers that moment.
      const covered = input.statusHistory.some((h) => Math.abs(ms(h.at) - ms(a.occurredAt)) <= SAME_MOVE_MS);
      const known = input.edits?.some((e) => Math.abs(ms(e.at) - ms(a.occurredAt)) <= SAME_MOVE_MS && editTitle(e.changes, input.users ?? []) != null);
      if (!covered && !known) items.push({ id: `a-${a.id}`, at: iso(a.occurredAt), kind: "note", title: "Change" });
      continue;
    }
    const dup = input.statusHistory.some((h) => h.toStatus === st.to && Math.abs(ms(h.at) - ms(a.occurredAt)) <= SAME_MOVE_MS);
    if (!dup) items.push({ id: `a-${a.id}`, at: iso(a.occurredAt), kind: "stage", title: stageTitle(st.from, st.to, labels) });
  }

  for (const e of input.edits ?? []) {
    const title = editTitle(e.changes, input.users ?? []);
    if (!title) continue;
    const by = e.actorUserId != null ? input.users?.find((u) => u.id === e.actorUserId)?.name : e.actorAgentId ? APP_NAME[e.actorAgentId] ?? e.actorAgentId : undefined;
    items.push({ id: `e-${e.id}`, at: iso(e.at), kind: "note", title, meta: by });
  }

  for (const t of input.tasks) {
    if (!t.dueDate) continue;
    const open = t.status === "created" || t.status === "in_progress";
    const booking = t.type === "meeting";
    if (!open && !booking) continue;
    items.push({ id: `t-${t.id}`, at: iso(t.dueDate), kind: booking ? "booking" : "task", title: en(t.title) });
  }

  for (const o of input.offers) {
    const state = o.acceptedAt ? "accepted" : o.sentAt ? "sent" : "created";
    items.push({ id: `o-${o.id}`, at: iso(o.acceptedAt ?? o.sentAt ?? o.createdAt), kind: "offer", title: `Offer ${state}: ${o.quoteNumber}` });
  }
  for (const d of input.documents) {
    items.push({ id: `d-${d.id}`, at: iso(d.createdAt), kind: "document", title: `${en(DOCUMENT_TITLE[d.kind as DocumentKind] ?? d.kind)}: ${d.number}` });
  }

  items.sort((x, y) => ms(y.at) - ms(x.at));
  // The form is where the lead began: always the bottom row.
  items.push({ id: "form", at: iso(input.lead.receivedDate ?? input.lead.createdAt), kind: "form", title: "Enquiry received", body: input.lead.message?.trim() || undefined });
  return items;
}
