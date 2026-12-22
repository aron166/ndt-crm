"use client";

import { useState, useTransition } from "react";
import { scheduleLeadCallback } from "@/app/actions/callbacks";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/FormField";

// PROPOSAL copy (all Hungarian strings in this file)
/** Date, time, note. Saves a booked call; a soft warning if the calendar step failed. */
export function ScheduleCallDialog({ leadId, open, onOpenChange, onSaved }: {
  leadId: number; open: boolean; onOpenChange: (open: boolean) => void; onSaved: (message: string) => void;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const r = await scheduleLeadCallback(leadId, { date, time, note });
      if ("error" in r && r.error) { setError(r.error); return; }
      setNote("");
      onOpenChange(false);
      onSaved("warning" in r && r.warning ? r.warning : "Hívás beütemezve.");
    });
  }

  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Hívás ütemezése</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3">
            <FormField label="Nap" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
            <FormField label="Időpont" required><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
            <FormField label="Megjegyzés"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} /></FormField>
            {error && <p role="alert" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Mégse</Button>
            <Button type="button" onClick={save} disabled={pending || !date || !time}>{pending ? "Mentés..." : "Mentés"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
