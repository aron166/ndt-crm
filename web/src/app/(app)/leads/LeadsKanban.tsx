"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deleteLead } from "@/app/actions/leads";
import { DeleteCardDialog, type DeleteCascade } from "@/components/DeleteCardDialog";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { useRowSave } from "@/components/useRowSave";
import { en } from "@/lib/en";
import { writeCallNote } from "@/lib/leads/call-note";
import type { Kind } from "@/lib/leads/kinds";
import type { ScriptVariant } from "@/lib/leads/scripts";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import { moneyShort } from "@/lib/money";
import { CallOutcomeModal } from "./CallOutcomeModal";
import { LeadCard, personNameOf, type Lead } from "./LeadCard";
import { StageChoice } from "./StageChoice";
import s from "./board.module.css";

export interface BoardColumn {
  kind: Kind; label: string;
  /** Of every opportunity in it, also the ones past the last card. */
  count: number; value: number;
  /** The list of all of them. */
  all: string;
  /** What happens here, by stage. */
  about: { label: string; text: string }[];
  /** Booking one of its stages is the order. */
  order: boolean;
}

export function LeadsKanban({ columns, leads: initialLeads, stages, scriptVariants }: { columns: BoardColumn[]; leads: Lead[]; stages: LeadStatusDef[]; scriptVariants: ScriptVariant[] }) {
  const router = useRouter();
  /** Deleted here, still in the list until the server answers. */
  const [gone, setGone] = useState<number[]>([]);
  const leads = initialLeads.filter((l) => !gone.includes(l.id));
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [hoverCol, setHoverCol] = useState<Kind | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Lead | null>(null);
  // An open window keeps the card it was opened with: a refresh may take that card off the board.
  const [calling, setCalling] = useState<Lead | null>(null);
  const [moving, setMoving] = useState<{ lead: Lead; target: string } | null>(null);
  /** Dropped on a column with more than one stage in it: which one. */
  const [choosing, setChoosing] = useState<{ lead: Lead; moves: Lead["moves"] } | null>(null);
  const { save, said } = useRowSave();

  const lead = (id: number | null) => (id == null ? null : leads.find((l) => l.id === id) ?? null);
  /** The stages of a column a card may go to. In its own column there is nothing to drop. */
  const targets = (l: Lead | null, kind: Kind) => (!l || l.kind === kind ? [] : l.moves.filter((m) => m.kind === kind));
  const dragging = lead(draggingId);

  function handleDrop(kind: Kind) {
    const to = targets(dragging, kind);
    setDraggingId(null); setHoverCol(null);
    if (!dragging || to.length === 0) return;
    if (to.length === 1) setMoving({ lead: dragging, target: to[0].stage }); else setChoosing({ lead: dragging, moves: to });
  }

  function handleDelete(id: number) {
    setPendingDelete(lead(id));
  }

  function confirmDelete(cascade: DeleteCascade) {
    if (!pendingDelete) return;
    const { id } = pendingDelete;
    setPendingDelete(null);
    setGone((ids) => [...ids, id]);
    save(id, async () => {
      const res = await deleteLead(id, cascade);
      if (!res?.error) router.refresh();
      return res;
    }, () => setGone((ids) => ids.filter((x) => x !== id))); // it is still there: the card comes back
  }

  const pendingPersonName = pendingDelete ? personNameOf(pendingDelete) ?? "" : "";

  return (
    <>
    {moving && (
      <LeadMoveDialog
        leadId={moving.lead.id}
        from={moving.lead.status}
        target={moving.target}
        targetLabel={en(stages.find((x) => x.key === moving.target)?.label) ?? moving.target}
        onClose={() => setMoving(null)}
        onMoved={() => { setMoving(null); router.refresh(); }}
      />
    )}
    {choosing && (
      <StageChoice moves={choosing.moves} onClose={() => setChoosing(null)}
        onPick={(target) => { setMoving({ lead: choosing.lead, target }); setChoosing(null); }} />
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
      open={calling !== null}
      onClose={() => setCalling(null)}
      leadId={calling?.id ?? 0}
      stage={calling?.status ?? null}
      title={calling ? [personNameOf(calling), calling.company?.name].filter(Boolean).join(", ") : null}
      stageDescription={stages.find((x) => x.key === calling?.status)?.description ?? null}
      onLogged={() => { if (calling) writeCallNote(calling.id, ""); router.refresh(); }} // a note left on the lead page is spent
      scriptVariants={scriptVariants}
    />
    <div className={s.board} data-one={columns.length === 1 || undefined}>
      {columns.map((col) => {
        const cards = leads.filter((l) => l.kind === col.kind), free = targets(dragging, col.kind).length > 0;
        return (
          <section
            key={col.kind}
            aria-label={col.label}
            className={s.col}
            data-hover={(free && hoverCol === col.kind) || undefined}
            data-shut={(dragging && !free && dragging.kind !== col.kind) || undefined}
            onDragOver={(e) => { if (free) { e.preventDefault(); setHoverCol(col.kind); } }}
            onDragLeave={() => setHoverCol((p) => p === col.kind ? null : p)}
            onDrop={() => handleDrop(col.kind)}
          >
            <header className={s.colHead} data-kind={col.kind}>
              <h2>{col.label}</h2>
              <span className={s.count}>{col.count}</span>
              <span className={s.colSum}>{col.order && <span title="Booking this is the order">order</span>}{col.value > 0 && moneyShort(col.value).replace(" Ft", "")}</span>
            </header>

            {col.about.length > 0 && (
              <details className={s.about}>
                <summary>What happens here</summary>
                {col.about.map((a) => <p key={a.label}>{col.about.length > 1 && <b>{a.label}: </b>}{a.text}</p>)}
              </details>
            )}

            <div className={s.cards}>
              {cards.map((l) => (
                <LeadCard
                  key={l.id}
                  lead={l}
                  onDragStart={setDraggingId}
                  onDragEnd={() => { setDraggingId(null); setHoverCol(null); }}
                  onDelete={handleDelete}
                  onCall={() => setCalling(l)}
                  onMove={(_, target) => setMoving({ lead: l, target })}
                  dragging={draggingId === l.id}
                  said={said(l.id)}
                />
              ))}
              {col.count === 0 && <p className={s.none}>None</p>}
            </div>
            {col.count > cards.length && cards.length > 0 && <Link href={col.all} className={`btn-text ${s.all}`}>All {col.count} in the list</Link>}
          </section>
        );
      })}
    </div>
    </>
  );
}
