"use client";

import { useState } from "react";
import { en } from "@/lib/en";
import { scheduleLeadCallback } from "@/app/actions/callbacks";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/FormField";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** Date, time, note. Saves a booked call; a soft warning if the calendar step failed. */
export function ScheduleCallDialog({ leadId, open, onOpenChange, onSaved }: {
  leadId: number; open: boolean; onOpenChange: (open: boolean) => void; onSaved: (message: string) => void;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function save() {
    setError(null);
    startTransition(async () => {
      const r = await scheduleLeadCallback(leadId, { date, time, note });
      if ("error" in r && r.error) { setError(r.error); return; }
      setNote("");
      onOpenChange(false);
      onSaved("warning" in r && r.warning ? en(r.warning) : "Call scheduled.");
    });
  }

  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Next step</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3">
            <FormField label="Day of the call" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
            <FormField label="Time" required><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
            <FormField label="Note"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} /></FormField>
            {error && <p role="alert" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="button" onClick={save} disabled={pending || !date || !time}>{pending ? "Saving..." : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
