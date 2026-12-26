"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteLead } from "@/app/actions/leads";
import { DeleteCardDialog, type DeleteCascade } from "@/components/DeleteCardDialog";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { en } from "@/lib/en";
import { writeCallNote } from "@/lib/leads/call-note";
import { kindOf } from "@/lib/leads/kinds";
import { displayScriptText, isPlaceholderText } from "@/lib/leads/placeholder";
import type { ScriptVariant } from "@/lib/leads/scripts";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import { moneyShort } from "@/lib/money";
import { useBusy } from "@/lib/use-busy";
import { CallOutcomeModal } from "./CallOutcomeModal";
import { LeadCard, personNameOf, type Lead } from "./LeadCard";
import s from "./board.module.css";

interface LeadsKanbanProps {
  statuses: LeadStatusDef[];
  leads: Lead[];
  /** Total leads per column (the board shows at most `columnLimit` of them). */
  columnTotals: Record<string, number>;
  columnLimit: number;
  scriptVariants: ScriptVariant[];
}

export function LeadsKanban({ statuses, leads: initialLeads, columnTotals, columnLimit, scriptVariants }: LeadsKanbanProps) {
  const router = useRouter();
  /** Deleted here, still in the list until the server answers. */
  const [gone, setGone] = useState<number[]>([]);
  const leads = initialLeads.filter((l) => !gone.includes(l.id));
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [hoverCol, setHoverCol] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Lead | null>(null);
  const [callingId, setCallingId] = useState<number | null>(null);
  const [moving, setMoving] = useState<{ id: number; target: string } | null>(null);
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
    setGone((ids) => [...ids, lead.id]);
    startTransition(async () => { await deleteLead(lead.id, cascade); router.refresh(); });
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
      title={calling ? [personNameOf(calling), calling.company?.name].filter(Boolean).join(", ") : null}
      stageDescription={statuses.find((s) => s.key === calling?.status)?.description ?? null}
      onLogged={() => { if (callingId !== null) writeCallNote(callingId, ""); router.refresh(); }} // a note left on the lead page is spent
      scriptVariants={scriptVariants}
    />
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
              <span className={s.colSum}>{status.isCommitment && <span title="Booking this is the order">order</span>}{sum > 0 && moneyShort(sum).replace(" Ft", "")}</span>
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
                  onLost={(id) => setMoving({ id, target: "lost" })}
                  dragging={draggingId === lead.id}
                />
              ))}
              {cards.length === 0 && <p className={s.none}>None</p>}
            </div>
          </section>
        );
      })}
    </div>
    </>
  );
}
