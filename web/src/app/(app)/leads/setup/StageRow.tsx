"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GripVertical, Trash2 } from "lucide-react";
import { deleteLeadStatus, upsertLeadStatus } from "@/app/actions/leads";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import { en } from "@/lib/en";
import { isPlaceholderText } from "@/lib/leads/placeholder";
import { STAGE_DESCRIPTION_MAX, STAGE_DESCRIPTION_PLACEHOLDER } from "@/lib/leads/statuses";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import { Swatches } from "./Swatches";
import m from "./setup.module.css";

export interface LeadStatus {
  id: number;
  key: string;
  label: string;
  color: string;
  position: number;
  isInitial: boolean;
  isTerminal: boolean;
  isCommitment: boolean;
  description: string | null;
}

export const hasScript = (st: Pick<LeadStatus, "description">) => !!st.description && !isPlaceholderText(st.description);

/** One stage: a line, and its form under it when it is opened. */
export function StageRow({ status, dragHandle }: { status: LeadStatus; dragHandle: React.HTMLAttributes<HTMLSpanElement> & { draggable?: boolean } }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(status.label);
  const [color, setColor] = useState(status.color);
  const [description, setDescription] = useState(status.description ?? "");
  const [isInitial, setIsInitial] = useState(status.isInitial);
  const [isTerminal, setIsTerminal] = useState(status.isTerminal);
  const [isCommitment, setIsCommitment] = useState(status.isCommitment);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function save() {
    const data = new FormData();
    data.set("id", String(status.id));
    data.set("label", label);
    data.set("color", color);
    data.set("description", description);
    data.set("isInitial", String(isInitial));
    data.set("isTerminal", String(isTerminal));
    data.set("isCommitment", String(isCommitment));
    setError(null);
    startTransition(async () => {
      const res = await upsertLeadStatus(data);
      if (res?.error) { setError(res.error); return; }
      setEditing(false);
      router.refresh();
    });
  }

  function handleDelete() {
    if (!confirm(`Delete the stage “${en(status.label)}”? Its opportunities move to the first column.`)) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteLeadStatus(status.id);
      if (res?.error) setError(res.error);
      router.refresh();
    });
  }

  const words = [status.isInitial && "first", status.isCommitment && "order", status.isTerminal && "closed", hasScript(status) && "script"].filter(Boolean).join(", ");
  return (<>
    <div className={m.item}>
      <span {...dragHandle} title="Drag to reorder" className={m.grip}><GripVertical size={14} aria-hidden /></span>
      {/* A summary, not a button: someone who may only read opens it too. */}
      <details open={editing} className={m.fold}>
        <summary onClick={(e) => { e.preventDefault(); setEditing(!editing); }}>
          <span className={m.dot} style={{ background: status.color }} />
          <span className={m.itemName}>{en(status.label)}</span>
          <span className={m.words}>{words}</span>
        </summary>
        {editing && <div className={m.form}>
          <FormField label="Stage name"><input className="input-ds" value={label} onChange={(e) => setLabel(e.target.value)} /></FormField>
          <Swatches value={color} onChange={setColor} />
          <FormField label="What do we do in this stage?" hint="Shown over the board column and in the call dialog.">
            <textarea className="input-ds" value={description} onChange={(e) => setDescription(e.target.value)} rows={6} maxLength={STAGE_DESCRIPTION_MAX} placeholder={en(STAGE_DESCRIPTION_PLACEHOLDER)} />
          </FormField>
          <div className={m.checks}>
            <label className={m.check}>
              <input type="checkbox" checked={isInitial} onChange={(e) => { setIsInitial(e.target.checked); if (e.target.checked) { setIsTerminal(false); setIsCommitment(false); } }} />
              First (new ones arrive here)
            </label>
            <label className={m.check}>
              <input type="checkbox" checked={isCommitment} onChange={(e) => { setIsCommitment(e.target.checked); if (e.target.checked) { setIsInitial(false); setIsTerminal(false); } }} />
              Order (booking = the order)
            </label>
            <label className={m.check}>
              <input type="checkbox" checked={isTerminal} onChange={(e) => { setIsTerminal(e.target.checked); if (e.target.checked) { setIsInitial(false); setIsCommitment(false); } }} />
              Closed (greyed)
            </label>
          </div>
          <div className={m.actions}>
            <button type="button" className="btn primary" onClick={save} disabled={isPending}>{isPending ? "Saving..." : "Save"}</button>
            <button type="button" className="btn ghost" onClick={() => { setEditing(false); setError(null); }}>Cancel</button>
          </div>
        </div>}
      </details>
      <button type="button" aria-label={`Delete: ${en(status.label)}`} title="Delete" onClick={handleDelete} className={`btn sm icon ghost ${m.quiet}`}><Trash2 aria-hidden /></button>
    </div>
    <FormError>{error}</FormError>
  </>);
}
