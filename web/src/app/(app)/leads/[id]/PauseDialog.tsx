"use client";

import { useState } from "react";
import { pauseLeadAction } from "@/app/actions/leads";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/FormField";
import { RECALL_REASONS, RECALL_REASON_LABEL } from "@/lib/leads/lifecycle";
import { pauseChoices } from "@/lib/leads/next-move";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** Until when and why. The stage stays; it is off the daily list until that day. */
export function PauseDialog({ leadId, onClose, onSaved }: { leadId: number; onClose: () => void; onSaved: () => void }) {
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));
  const [choices] = useState(() => pauseChoices(new Date()));

  function save() {
    setError(null);
    start(async () => {
      const r = await pauseLeadAction(leadId, { day, reason, note });
      if ("error" in r) { setError(r.error); return; }
      onSaved();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Pause until a date</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="text-sm" style={{ color: "var(--ui-text-muted)" }}>It keeps its stage, leaves the daily list and comes back on the day with a call to make.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick dates">
            {choices.map((c) => <Button key={c.label} type="button" variant="outline" aria-pressed={day === c.day} onClick={() => setDay(c.day)}>{c.label}</Button>)}
          </div>
          <FormField label="Until" required><Input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></FormField>
          <FormField label="Why it waits" required>
            <select value={reason} onChange={(e) => setReason(e.target.value)} className="input-ds">
              <option value="">Choose a reason</option>
              {RECALL_REASONS.map((r) => <option key={r} value={r}>{RECALL_REASON_LABEL[r]}</option>)}
            </select>
          </FormField>
          <FormField label="Note"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></FormField>
          {error && <p role="alert" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="button" onClick={save} disabled={pending || !day || !reason}>{pending ? "Saving..." : "Pause"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
