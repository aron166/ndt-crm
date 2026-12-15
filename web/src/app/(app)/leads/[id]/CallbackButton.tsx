"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { scheduleLeadCallback } from "@/app/actions/callbacks";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/FormField";

// PROPOSAL copy (all Hungarian strings in this file)
/** Visszahívás: date, time, note. Saves a callback task; a soft warning if the calendar step failed. */
export function CallbackButton({ leadId }: { leadId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setMsg(null);
    startTransition(async () => {
      const r = await scheduleLeadCallback(leadId, { date, time, note });
      if ("error" in r && r.error) { setMsg({ ok: false, text: r.error }); return; }
      setOpen(false);
      setNote("");
      setMsg("warning" in r && r.warning ? { ok: false, text: r.warning } : { ok: true, text: "Visszahívás elmentve." });
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => { setMsg(null); setOpen(true); }}>Visszahívás</Button>
      {msg && !open && <p role="status" aria-live="polite" style={{ color: msg.ok ? "var(--ui-success-text)" : "var(--ui-danger-text)" }}>{msg.text}</p>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Visszahívás ütemezése</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3">
            <FormField label="Nap" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
            <FormField label="Időpont" required><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
            <FormField label="Megjegyzés"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} /></FormField>
            {msg && <p role="alert" style={{ color: "var(--ui-danger-text)" }}>{msg.text}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Mégsem</Button>
            <Button type="button" onClick={save} disabled={pending || !date || !time}>{pending ? "Mentés..." : "Mentés"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
