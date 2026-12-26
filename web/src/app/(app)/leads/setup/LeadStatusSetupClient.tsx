"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { createLeadStatus, reorderLeadStatuses, seedDefaultLeadStatuses } from "@/app/actions/leads";
import { Section } from "@/components/frame/Section";
import { FormField } from "@/components/ui/FormField";
import { DEFAULT_DATA_COLOR } from "@/lib/data-colors";
import { useBusy } from "@/lib/use-busy";
import { hasScript, StageRow, type LeadStatus } from "./StageRow";
import { Swatches } from "./Swatches";
import m from "./setup.module.css";

export function LeadStatusSetupClient({ statuses }: { statuses: LeadStatus[] }) {
  const router = useRouter();
  const [items, setItems] = useState(statuses);
  const [prevStatuses, setPrevStatuses] = useState(statuses);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newColor, setNewColor] = useState<string>(DEFAULT_DATA_COLOR);
  const [isPending, startTransition] = useBusy();

  // Render-phase sync when the server sends a fresh order/list.
  if (prevStatuses !== statuses) {
    setPrevStatuses(statuses);
    setItems(statuses);
  }

  function handleDrop() {
    if (dragIndex === null || overIndex === null || dragIndex === overIndex) {
      setDragIndex(null); setOverIndex(null);
      return;
    }
    const prev = items;
    const next = [...items];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(overIndex, 0, moved);
    setItems(next);
    setDragIndex(null); setOverIndex(null);
    const orderedIds = next.map((s) => s.id);
    startTransition(async () => {
      const res = await reorderLeadStatuses(orderedIds);
      if (res?.error) setItems(prev);
      router.refresh();
    });
  }

  function handleAdd() {
    if (!newLabel.trim()) return;
    const data = new FormData();
    data.set("label", newLabel.trim());
    data.set("color", newColor);
    startTransition(async () => {
      await createLeadStatus(data);
      setNewLabel(""); setNewColor(DEFAULT_DATA_COLOR); setAdding(false);
      router.refresh();
    });
  }

  if (items.length === 0) {
    return (
      <Section title="Stages" count="none yet">
        <button type="button" className="btn primary" disabled={isPending} onClick={() => startTransition(async () => { await seedDefaultLeadStatuses(); router.refresh(); })}>
          Create default stages
        </button>
      </Section>
    );
  }

  const scripts = items.filter(hasScript).length;
  return (
    <Section title="Stages" count={`${items.length}, ${scripts || "none"} with a script`}>
      {items.map((status, i) => (
        <div
          key={status.id} className={m.slot} data-dragged={dragIndex === i || undefined} data-over={(dragIndex !== null && overIndex === i && dragIndex !== i) || undefined}
          onDragOver={(e) => { e.preventDefault(); setOverIndex(i); }} onDrop={handleDrop}
        >
          <StageRow status={status} dragHandle={{ draggable: true, onDragStart: () => setDragIndex(i), onDragEnd: () => { setDragIndex(null); setOverIndex(null); } }} />
        </div>
      ))}
      {adding ? (
        <div className={m.form}>
          <FormField label="Stage name">
            <input className="input-ds" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="e.g. Offer being discussed" autoFocus onKeyDown={(e) => e.key === "Enter" && handleAdd()} />
          </FormField>
          <Swatches value={newColor} onChange={setNewColor} />
          <div className={m.actions}>
            <button type="button" className="btn primary" onClick={handleAdd} disabled={isPending || !newLabel.trim()}>Add</button>
            <button type="button" className="btn ghost" onClick={() => { setAdding(false); setNewLabel(""); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className={`btn sm ${m.add}`} onClick={() => setAdding(true)}><Plus aria-hidden />Add stage</button>
      )}
    </Section>
  );
}
