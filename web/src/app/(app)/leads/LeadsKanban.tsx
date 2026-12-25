"use client";

import { writeCallNote } from "@/lib/leads/call-note";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { boardParams } from "./view";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Bell, CalendarDays, MoreHorizontal, PhoneCall } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Initials } from "@/components/ui/Initials";
import { deleteLead, getWinOffer, setLeadOutcomeAction } from "@/app/actions/leads";
import { DeleteCardDialog, type DeleteCascade } from "@/components/DeleteCardDialog";
import { leadPhone } from "@/lib/leads/lead-phone";
import { CallOutcomeModal } from "./CallOutcomeModal";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { acceptOnWin, wonConfirm } from "@/lib/leads/next-move";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import { kindOf } from "@/lib/leads/kinds";
import { sourceLabel } from "@/lib/leads/sources";
import { moneyShort } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import {
  LEAD_OUTCOMES, LEAD_OUTCOME_LABEL, callbackTone, daysSince, type LeadOutcome,
} from "@/lib/leads/outcomes";
import { isTier } from "@/lib/leads/tier";
import { formatMinutesEn } from "@/lib/leads/first-contact";
import type { ScriptVariant } from "@/lib/leads/scripts";
import { displayScriptText, isPlaceholderText } from "@/lib/leads/placeholder";
import s from "./board.module.css";
import { useCan } from "@/components/access/Access";
import { useBusy } from "@/lib/use-busy";

interface Lead {
  id: number;
  status: string | null;
  outcome: string;
  source: string | null;
  sourceApp: string | null;
  channel: string | null;
  subject: string | null;
  serviceInterest: string | null;
  message: string | null;
  estimatedValue: number | null;
  tier: string | null;
  firstContactMin: number | null;
  tierFlag: "due" | "overdue" | null;
  createdAt: string | Date;
  lastContactAt: string | null;
  callbackDueAt: string | null;
  customFields: Record<string, unknown> | null;
  attempts: number;
  nextAction: string | null;
  nextDue: string | null;
  owner?: string | null;
  recallDate: string | null;
  held?: boolean;
  company: { id: number; name: string } | null;
  contact: {
    id: number;
    phone: string | null;
    email: string | null;
    person: { id: number; firstName: string | null; lastName: string | null; phone: string | null } | null;
  } | null;
}

interface LeadsKanbanProps {
  statuses: LeadStatusDef[];
  leads: Lead[];
  /** Total leads per column (the board shows at most `columnLimit` of them). */
  columnTotals: Record<string, number>;
  columnLimit: number;
  scriptVariants: ScriptVariant[];
  /** Recall/lost list view (single column) or null for the main board. */
  sideView?: "recall" | "lost" | null;
}

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short" });
const shortDate = (v: string) => day.format(new Date(v));

function personNameOf(lead: Lead): string | null {
  const p = lead.contact?.person;
  if (p) return `${p.lastName ?? ""} ${p.firstName ?? ""}`.trim() || null;
  return (lead.customFields?.contact_name as string | undefined) ?? null;
}

/** One sheet: who, at which company, what is next and when, what it is worth. The rest is one quiet line or in the menu. */
function LeadCard({
  lead, onDragStart, onDragEnd, onDelete, onCall, onOutcome, dragging,
}: {
  lead: Lead;
  onDragStart: (id: number) => void;
  onDragEnd: () => void;
  onDelete: (id: number) => void;
  onCall: (id: number) => void;
  onOutcome: (id: number, outcome: LeadOutcome) => void;
  dragging: boolean;
}) {
  const router = useRouter();
  const canDelete = useCan("records.delete");
  const href = `/leads/${lead.id}?${boardParams(useSearchParams())}`;
  const personName = personNameOf(lead);
  const phone = leadPhone(lead);
  const days = daysSince(lead.lastContactAt);
  const due = lead.nextDue ? dueLabel(new Date(lead.nextDue), new Date()) : null;
  const late = due?.late || lead.tierFlag === "overdue" || callbackTone(lead.callbackDueAt) === "overdue";
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const facts = [
    isTier(lead.tier) && `Tier ${lead.tier}`,
    lead.attempts > 0 && `${lead.attempts} of ${MAX_ATTEMPTS} calls`,
    days === null ? "never reached" : days === 0 ? "reached today" : `reached ${days} ${days === 1 ? "day" : "days"} ago`,
    lead.firstContactMin != null && `first contact in ${formatMinutesEn(lead.firstContactMin)}`,
    lead.channel === "manual" && lead.source && `from ${sourceLabel(lead.source, null)}`,
  ].filter(Boolean).join(", ");

  return (
    <article
      draggable
      onDragStart={() => onDragStart(lead.id)}
      onDragEnd={onDragEnd}
      onClick={() => router.push(href)}
      className={s.card}
      data-late={late || undefined}
      data-dragging={dragging || undefined}
    >
      <div className={s.head}>
        <div className={s.who}>
          <Link href={href} onClick={stop} className={s.name} title={personName && lead.company ? personName : undefined}>
            {lead.company?.name ?? personName ?? lead.serviceInterest ?? lead.subject ?? "Unnamed lead"}
          </Link>
          {lead.company && personName && <span className={s.sub}>{personName}</span>}
        </div>
        <button type="button" className={s.call} draggable={false} data-late={late || undefined} aria-label={`Log a call: ${lead.company?.name ?? personName ?? ""}`} title="Log a call" onClick={(e) => { stop(e); onCall(lead.id); }}>
          <PhoneCall size={17} aria-hidden />
        </button>
      </div>

      {(lead.held || lead.tierFlag || lead.recallDate || lead.callbackDueAt) && (
        <div className={s.flags}>
          {lead.held && <span>Waiting for a check</span>}
          {lead.tierFlag && <span data-late={lead.tierFlag === "overdue" || undefined}>{lead.tierFlag === "overdue" ? "First call is late" : "Call within an hour"}</span>}
          {lead.recallDate && <span>Call back {shortDate(lead.recallDate)}</span>}
          {lead.callbackDueAt && <span data-late={callbackTone(lead.callbackDueAt) === "overdue" || undefined}>Agreed call {formatDateTime(lead.callbackDueAt)}</span>}
        </div>
      )}
      <p className={s.facts}>{facts}</p>

      <div className={s.foot}>
        <div className={s.next}>
          <span>{en(lead.nextAction) ?? "No next step"}</span>
          {due && <span className={s.due}>{late ? <Bell size={14} aria-hidden /> : <CalendarDays size={14} aria-hidden />}{due.text}</span>}
        </div>
        {lead.estimatedValue != null && <span className={s.value}>{moneyShort(lead.estimatedValue)}</span>}
      </div>
      <div className={s.bottom} onClick={stop}>
        {lead.owner ? <span className={s.owner}><Initials name={lead.owner} />{lead.owner}</span> : <span className={s.noOwner}>No owner</span>}
        {phone && <a href={`tel:${phone.replace(/\s+/g, "")}`} draggable={false} className={s.phone}>{phone}</a>}
        <DropdownMenu>
          <DropdownMenuTrigger className={s.more} aria-label="Lead actions" draggable={false}><MoreHorizontal size={18} aria-hidden /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-44">
            {LEAD_OUTCOMES.filter((o) => o !== "open" && o !== lead.outcome).map((o) => (
              <DropdownMenuItem key={o} onClick={() => onOutcome(lead.id, o)}>Mark as {LEAD_OUTCOME_LABEL[o].toLowerCase()}</DropdownMenuItem>
            ))}
            {canDelete && <DropdownMenuSeparator />}
            {canDelete && <DropdownMenuItem variant="destructive" onClick={() => onDelete(lead.id)}>Delete the lead</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  );
}

export function LeadsKanban({ statuses, leads: initialLeads, columnTotals, columnLimit, scriptVariants }: LeadsKanbanProps) {
  const router = useRouter();
  const [leads, setLeads] = useState<Lead[]>(initialLeads);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [hoverCol, setHoverCol] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Lead | null>(null);
  const [callingId, setCallingId] = useState<number | null>(null);
  const [moving, setMoving] = useState<{ id: number; target: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useBusy();

  function handleDrop(statusKey: string) {
    if (!draggingId) return;
    const lead = leads.find((l) => l.id === draggingId);
    const id = draggingId;
    setDraggingId(null); setHoverCol(null);
    if (!lead || lead.status === statusKey) return;
    setMoving({ id, target: statusKey });
  }

  function handleDelete(id: number) {
    const lead = leads.find((l) => l.id === id);
    if (lead) setPendingDelete(lead);
  }

  function confirmDelete(cascade: DeleteCascade) {
    const lead = pendingDelete;
    if (!lead) return;
    setPendingDelete(null);
    setLeads((prev) => prev.filter((l) => l.id !== lead.id));
    startTransition(async () => { await deleteLead(lead.id, cascade); router.refresh(); });
  }

  function handleOutcome(id: number, outcome: LeadOutcome) {
    if (outcome === "open") return;
    // Lost opens the move dialog (reason picker) instead of a prompt.
    if (outcome === "lost") { setMoving({ id, target: "lost" }); return; }
    const snapshot = leads;
    startTransition(async () => {
      const win = await getWinOffer(id);
      if ("error" in win) { setError(win.error); return; }
      if (!confirm(wonConfirm(win.stage, win.out))) return;
      // Won leaves the active board: optimistic remove, a failure puts it back.
      setLeads((prev) => prev.filter((l) => l.id !== id));
      const res = await setLeadOutcomeAction(id, outcome, null, acceptOnWin(win.stage, win.out));
      if (res && "error" in res) { setLeads(snapshot); setError(res.error); return; }
      if (res.warning) setError(en(res.warning));
      router.refresh();
    });
  }

  const colLeads = (statusKey: string) => leads.filter((l) => l.status === statusKey);

  const pendingPersonName = pendingDelete ? personNameOf(pendingDelete) ?? "" : "";
  const calling = callingId != null ? leads.find((l) => l.id === callingId) ?? null : null;

  return (
    <>
    {moving && (
      <LeadMoveDialog
        leadId={moving.id}
        from={leads.find((l) => l.id === moving.id)?.status ?? null}
        target={moving.target}
        targetLabel={en(statuses.find((x) => x.key === moving.target)?.label) ?? moving.target}
        onClose={() => setMoving(null)}
        onMoved={() => { setMoving(null); router.refresh(); }}
      />
    )}
    <DeleteCardDialog
      open={pendingDelete !== null}
      kind="lead"
      label={pendingDelete?.serviceInterest || pendingDelete?.subject || "New enquiry"}
      company={pendingDelete?.company ?? null}
      person={pendingPersonName ? { name: pendingPersonName } : null}
      onConfirm={confirmDelete}
      onClose={() => setPendingDelete(null)}
    />
    <CallOutcomeModal
      open={callingId !== null}
      onClose={() => setCallingId(null)}
      leadId={callingId ?? 0}
      stage={calling?.status ?? null}
      title={calling ? [personNameOf(calling), calling.company?.name].filter(Boolean).join(" · ") : null}
      stageDescription={statuses.find((s) => s.key === calling?.status)?.description ?? null}
      onLogged={() => { if (callingId !== null) writeCallNote(callingId, ""); router.refresh(); }} // a note left on the lead page is spent
      scriptVariants={scriptVariants}
    />
    {error && (
      <div className="panel" style={{ marginBottom: 12 }}>
        <div className="panel-pad flex items-center justify-between" style={{ fontSize: 14, color: "var(--ui-danger-text)" }}>
          {error}
          <Button variant="outline" size="sm" onClick={() => setError(null)}>OK</Button>
        </div>
      </div>
    )}
    <div className={s.board} data-one={statuses.length === 1 || undefined}>
      {statuses.map((status) => {
        const cards = colLeads(status.key);
        const total = columnTotals[status.key] ?? cards.length;
        const sum = cards.reduce((n, l) => n + (l.estimatedValue ?? 0), 0);

        return (
          <section
            key={status.key}
            aria-label={en(status.label)}
            className={s.col}
            data-hover={hoverCol === status.key || undefined}
            onDragOver={(e) => { e.preventDefault(); setHoverCol(status.key); }}
            onDragLeave={() => setHoverCol((p) => p === status.key ? null : p)}
            onDrop={() => handleDrop(status.key)}
          >
            <header className={s.colHead} data-kind={kindOf({ status: status.key, offerOut: status.key.startsWith("demo_") })}>
              <h2>{en(status.label)}</h2>
              <span className={s.count} title={total > cards.length ? `The newest ${columnLimit} are shown` : undefined}>
                {total > cards.length ? `${cards.length} of ${total}` : total}
              </span>
              {status.isCommitment && status.key !== "ordered" && <span className={s.colSum} title="Booking this is the order">order</span>}
              {sum > 0 && <span className={s.colSum}>{moneyShort(sum)}</span>}
            </header>

            {status.description && !isPlaceholderText(status.description) && (
              <details className={s.about}>
                <summary>What happens here</summary>
                <p>{displayScriptText(status.description)}</p>
              </details>
            )}

            <div className={s.cards}>
              {cards.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  onDragStart={setDraggingId}
                  onDragEnd={() => { setDraggingId(null); setHoverCol(null); }}
                  onDelete={handleDelete}
                  onCall={setCallingId}
                  onOutcome={handleOutcome}
                  dragging={draggingId === lead.id}
                />
              ))}
              {cards.length === 0 && <p className={s.none}>No lead here</p>}
            </div>
          </section>
        );
      })}
    </div>
    </>
  );
}
