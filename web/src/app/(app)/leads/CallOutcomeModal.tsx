"use client";

import { writeCallNote } from "@/lib/leads/call-note";
import { displayScriptLabel, displayScriptText } from "@/lib/leads/placeholder";
import Link from "next/link";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { logLeadCall } from "@/app/actions/leads";
import { correctCallOutcome } from "@/app/actions/calls";
import type { BookingConflictInfo } from "@/lib/leads/service";
import { outcomesFor, CALL_TYPES, callEndsJob, type CallOutcomeKey, isLostCallOutcome, LOST_REASON_MAX, TECHNOLOGY_WORD_MAX } from "@/lib/leads/outcomes";
import { FormField } from "@/components/ui/FormField";
import { en } from "@/lib/en";
import { localInputToIso } from "./[id]/booking/booking-view";
import type { ScriptVariant } from "@/lib/leads/scripts";

// "Call result" — the core lead interaction. Validation (note required,
// callback needs date+hour, meeting needs who) is enforced SERVER-side in
// lib/leads/service.ts; the `required` attributes here are just UX.

import { END_JOB_CONFIRM } from "@/lib/leads/next-move";
import { useBusy } from "@/lib/use-busy";

export function CallOutcomeModal({
  open, onClose, leadId, stage = null, title, stageDescription, onLogged, scriptVariants = [], correctsInteractionId = null, initialOutcome, initialNote, hideMeetingBooked = false, onBook,
}: {
  open: boolean;
  onClose: () => void;
  leadId: number;
  /**
   * Set when this modal was opened to CORRECT an auto-derived outcome. The log
   * then goes through correctCallOutcome, which links the new interaction back
   * at the one it replaces — that link is what makes the agreement rate between
   * parsed and corrected outcomes measurable. Null = an ordinary call log.
   */
  correctsInteractionId?: number | null;
  /** Pre-selects this outcome each time the modal opens (default no_answer). */
  initialOutcome?: CallOutcomeKey;
  /** Pre-fills the note each time the modal opens (the lead page's calling mode). */
  initialNote?: string;
  /** The lead's stage: decides which results can be true. */
  stage?: string | null;
  /** The lead page books through its own drawer, so the outcome is not offered there. */
  hideMeetingBooked?: boolean;
  /** On the lead page the drawer is right here: open it instead of linking to the same page. */
  onBook?: (note: string) => void;
  title?: string | null;
  stageDescription?: string | null;
  onLogged?: () => void;
  scriptVariants?: ScriptVariant[];
}) {
  const [outcome, setOutcome] = useState<string>("no_answer");
  const [note, setNote] = useState("");
  // Pre-select on the closed -> open edge (adjust state during render, no effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open && initialOutcome) setOutcome(initialOutcome); if (open && initialNote) setNote(initialNote); }
  const [callbackAt, setCallbackAt] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [technologyWord, setTechnologyWord] = useState("");
  const [callType, setCallType] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy();
  const [savedConflicts, setSavedConflicts] = useState<BookingConflictInfo[] | null>(null);
  // A/B: deterministic per-lead assignment (leadId % length), not random or
  // "always A" — every variant needs data, and a re-render must not switch
  // the script mid-call. Empty ("Nincs szkript") when the tenant has none.
  const defaultScriptKey = scriptVariants[leadId % scriptVariants.length]?.key ?? "";
  const [scriptKey, setScriptKey] = useState(defaultScriptKey);
  const script = scriptVariants.find((v) => v.key === scriptKey) ?? null;

  function reset() {
    setOutcome("no_answer"); setNote(""); setCallbackAt(""); setLostReason(""); setError(null);
    setSavedConflicts(null);
    setScriptKey(defaultScriptKey); setTechnologyWord(""); setCallType("");
  }
  // The call is already saved while the conflict notice shows — closing then
  // must still refresh the parent, same as "OK".
  function handleClose() { const saved = savedConflicts !== null; reset(); onClose(); if (saved) onLogged?.(); }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (callEndsJob(stage, outcome) && !confirm(END_JOB_CONFIRM)) return;
    setError(null);
    startTransition(async () => {
      const payload = {
        outcome, note,
        // datetime-local is Budapest wall-clock time, whatever zone the browser is in.
        callbackAt: outcome === "callback_requested" && callbackAt ? localInputToIso(callbackAt) : null,
        // Booking happens only in the lead page drawer.
        demoWith: null, bookingAt: null, bookingKind: null,
        lostReason: isLostCallOutcome(outcome) ? lostReason : null,
        scriptVariant: scriptKey || undefined,
        technologyWord: technologyWord.trim() || undefined,
        callType: callType || null,
      };
      const res = correctsInteractionId
        ? await correctCallOutcome(correctsInteractionId, leadId, payload)
        : await logLeadCall(leadId, payload);
      if ("error" in res) { setError(res.error); return; }
      if (res.warning) alert(res.warning);
      if (res.bookingConflicts?.length > 0) { setSavedConflicts(res.bookingConflicts); return; }
      reset(); onClose(); onLogged?.();
    });
  }

  function acknowledgeConflicts() {
    reset(); onClose(); onLogged?.();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pending && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Call result</DialogTitle>
          {title && <p className="text-sm" style={{ color: "var(--ui-text-muted)" }}>{title}</p>}
        </DialogHeader>
        {stageDescription && (
          <div style={{ fontSize: 12, color: "var(--ui-text)", whiteSpace: "pre-wrap", background: "var(--ui-page)", border: "1px solid var(--ui-border)", borderRadius: 6, padding: "8px 10px", lineHeight: 1.5, maxHeight: 180, overflowY: "auto" }}>
            {displayScriptText(stageDescription)}
          </div>
        )}
        {scriptVariants.length > 0 && (
          <FormField label="Script">
            <select className="input-ds" value={scriptKey} onChange={(e) => setScriptKey(e.target.value)}>
              <option value="">No script</option>
              {scriptVariants.map((v) => <option key={v.key} value={v.key}>{en(displayScriptLabel(v.label))}</option>)}
            </select>
            {script && (script.body || script.liveMissing) && (
              <div style={{ marginTop: 8, fontSize: 13, color: "var(--ui-text)", whiteSpace: "pre-wrap", background: "var(--ui-page)", border: "1px solid var(--ui-border)", borderRadius: 6, padding: "8px 10px", lineHeight: 1.5, maxHeight: 220, overflowY: "auto" }}>
                {script.liveMissing ? "No live version: the script is still waiting for approval." : displayScriptText(script.body)}
              </div>
            )}
          </FormField>
        )}
        <FormField label="Customer's word for the technology" hint="What the customer said, word for word. Optional.">
          <Input
            value={technologyWord}
            onChange={(e) => setTechnologyWord(e.target.value)}
            maxLength={TECHNOLOGY_WORD_MAX}
            placeholder="e.g. anyagvizsgálat"
          />
        </FormField>
        {savedConflicts ? (
          <div style={{ background: "var(--ui-warning-surface)", color: "var(--ui-warning-text)", fontSize: 13, padding: "8px 10px", borderRadius: 6 }}>
            <p style={{ margin: "0 0 6px", fontWeight: 600 }}>Saved, but it clashes in the calendar:</p>
            {savedConflicts.map((c) => (
              <p key={c.taskId} style={{ margin: 0 }}>
                {en(c.title)} ({new Date(c.startsAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}):{" "}
                {c.movable === "existing"
                  ? "the existing booking has the lower priority, so it can be moved."
                  : "this new booking has the lower priority, so it can be moved."}
              </p>
            ))}
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Result" required>
            <select className="input-ds" value={outcome} onChange={(e) => setOutcome(e.target.value)} autoFocus>
              {outcomesFor(stage).filter((o) => !(hideMeetingBooked && o.key === "meeting_booked")).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </FormField>

          <FormField label="Call type">
            <select aria-label="Call type" className="input-ds" value={callType} onChange={(e) => setCallType(e.target.value)}>
              <option value="">not set</option>
              {CALL_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </FormField>

          {outcome === "callback_requested" && (
            <FormField label="Call back on (date and time)" required>
              <Input type="datetime-local" value={callbackAt} onChange={(e) => setCallbackAt(e.target.value)} required />
            </FormField>
          )}

          {outcome === "meeting_booked" && (
            onBook
              ? <Button type="button" variant="outline" onClick={() => onBook(note)}>Book a time</Button>
              : <p className="text-sm"><Link href={`/leads/${leadId}?mode=call&book=1`} onClick={() => { if (note.trim()) writeCallNote(leadId, note.trim()); }}>Book a time on the lead page</Link></p>
          )}

          {isLostCallOutcome(outcome) && (
            <FormField label="Why was it lost? (required)" required>
              <Input
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value)}
                required
                minLength={3}
                maxLength={LOST_REASON_MAX}
                placeholder="e.g. They have their own scanner · No concrete structures · Price too high"
              />
            </FormField>
          )}

          <FormField label="Note" required>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} required
              placeholder="What was said? What is the next step?" />
          </FormField>

          {error && <p className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={pending}>Cancel</Button>
            <Button type="submit" disabled={pending || outcome === "meeting_booked"}>
              {pending ? "Saving…" : "Log call"}
            </Button>
          </DialogFooter>
        </form>
        )}
        {savedConflicts && (
          <DialogFooter>
            <Button type="button" onClick={acknowledgeConflicts}>
OK
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
