"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getWinOffer, moveLead, type MoveLeadDetails } from "@/app/actions/leads";
import {
  LOST_REASONS, LOST_REASON_LABEL, RECALL_REASONS, RECALL_REASON_LABEL, OFFER_TYPES, OFFER_TYPE_LABEL,
} from "@/lib/leads/lifecycle";

import { END_JOB_CONFIRM, endsJob, wonConfirm } from "@/lib/leads/next-move";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

/** Stage-move dialog: collects the optional details, the server decides if the move is allowed. */
export function LeadMoveDialog({
  leadId, from, target, targetLabel, onClose, onMoved,
}: {
  leadId: number;
  /** The stage it leaves: leaving an order asks first. */
  from: string | null;
  target: string;
  targetLabel: string;
  onClose: () => void;
  onMoved: () => void;
}) {
  const [nextAction, setNextAction] = useState("");
  const [nextDue, setNextDue] = useState("");
  const [offerType, setOfferType] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [lostNote, setLostNote] = useState("");
  const [recallReason, setRecallReason] = useState("");
  const [recallDate, setRecallDate] = useState("");
  const [note, setNote] = useState("");
  const reopening = from === "lost";
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy();

  function submit() {
    if (reopening && !note.trim()) { setError("Say why it opens again"); return; }
    if (endsJob(from, target) && !confirm(END_JOB_CONFIRM)) return;
    const d: Record<string, string> = {};
    const put = (k: string, v: string) => { if (v.trim()) d[k] = v.trim(); };
    const iso = (v: string) => (v ? new Date(v).toISOString() : "");
    put("nextAction", nextAction);
    put("nextDue", iso(nextDue));
    if (reopening) put("note", note);
    if (target === "qualified") put("offerType", offerType);
    if (target === "lost") { put("lostReason", lostReason); put("lostNote", lostNote); }
    if (target === "recall") { put("recallReason", recallReason); put("recallDate", iso(recallDate)); }
    setError(null);
    startTransition(async () => {
      if (target === "won") {
        const win = await getWinOffer(leadId);
        if ("error" in win) { setError(win.error); return; }
        if (!confirm(wonConfirm(win.stage, win.out))) return;
      }
      const res = await moveLead(leadId, target, d as MoveLeadDetails);
      if (res && "error" in res) { setError(res.error); return; }
      if (res.warning) alert(res.warning);
      onMoved();
    });
  }

  const label = (text: string, id: string) => (
    <label htmlFor={id} className="block text-sm" style={{ color: "var(--ui-text-muted)", marginBottom: 2 }}>{text}</label>
  );
  const select = (id: string, value: string, set: (v: string) => void, options: readonly string[], labels: Record<string, string>, empty = "-") => (
    <select id={id} value={value} onChange={(e) => set(e.target.value)} className="input-ds">
      <option value="">{empty}</option>
      {options.map((o) => <option key={o} value={o}>{labels[o] ?? o}</option>)}
    </select>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{reopening ? "Open again" : target === "lost" ? "Close as lost" : `Move to: ${en(targetLabel)}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {reopening && (
            <div>
              {label("Why it opens again", "move-note")}
              <Textarea id="move-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
            </div>
          )}
          <div>
            {label("Next step", "move-next-action")}
            <Input id="move-next-action" type="text" value={nextAction} onChange={(e) => setNextAction(e.target.value)} />
          </div>
          <div>
            {label("Due", "move-next-due")}
            <Input id="move-next-due" type="datetime-local" value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
          </div>
          {target === "qualified" && (
            <div>
              {label("Offer type", "move-offer-type")}
              {select("move-offer-type", offerType, setOfferType, OFFER_TYPES, OFFER_TYPE_LABEL)}
            </div>
          )}
          {target === "lost" && (
            <>
              <div>
                {label("Lost reason", "move-lost-reason")}
                {select("move-lost-reason", lostReason, setLostReason, LOST_REASONS, LOST_REASON_LABEL, "Choose a reason")}
              </div>
              <div>
                {label(lostReason === "other" ? "Note (required)" : "Note", "move-lost-note")}
                <Textarea id="move-lost-note" rows={3} value={lostNote} onChange={(e) => setLostNote(e.target.value)} />
              </div>
            </>
          )}
          {target === "recall" && (
            <>
              <div>
                {label("Call back reason", "move-recall-reason")}
                {select("move-recall-reason", recallReason, setRecallReason, RECALL_REASONS, RECALL_REASON_LABEL)}
              </div>
              <div>
                {label("Call back date", "move-recall-date")}
                <Input id="move-recall-date" type="datetime-local" value={recallDate} onChange={(e) => setRecallDate(e.target.value)} />
              </div>
            </>
          )}
        </div>
        {error && <p role="alert" className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={pending}>
            {pending ? "Saving…" : reopening ? "Open again" : target === "lost" ? "Close" : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
