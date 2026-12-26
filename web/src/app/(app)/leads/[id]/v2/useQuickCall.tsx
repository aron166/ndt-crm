"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button as AButton } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import { en } from "@/lib/en";
import { callOutcomeLabel, type CallOutcomeKey } from "@/lib/leads/outcomes";
import { sendLeadCall } from "@/lib/quick-call";
import { DEFER_MS, useDeferredCall } from "./useDeferredCall";

/** Past this a second tap is a second call. */
const SAME_CALL_MS = 10 * 60_000;

/**
 * "No answer" and "Wrong number" are one tap. The write is deferred, so Undo can cancel it (interactions are append-only).
 * `say` shows a line on the page, `noteLogged` clears the note that went with the call.
 */
export function useQuickCall(leadId: number, { say, noteLogged }: { say: (m: { error?: string; note?: string } | null) => void; noteLogged: (sent?: string) => void }) {
  const router = useRouter();
  const toast = useToast();
  const pendingKey = `pendingCall:${leadId}`;
  // Only deletes the record of the same outcome, so an earlier commit cannot remove a later one's record.
  const clearPending = (outcome: string) => {
    try {
      const raw = sessionStorage.getItem(pendingKey);
      if (raw && (JSON.parse(raw) as { outcome: string }).outcome === outcome) sessionStorage.removeItem(pendingKey);
    } catch { /* storage blocked or unreadable */ }
  };
  // Global toast: still shown if the page was left before the write finished. On the page the "Saved" line must go too.
  const failed = (msg: string, outcome: string) => { clearPending(outcome); say({ error: `The call was not saved: ${msg}` }); toast({ body: msg, type: "error", autoHideDuration: 10000 }); };
  // A tap whose answer was lost may be saved already: the same result tapped again soon is that call, so it keeps its id.
  const unsaved = useRef<{ outcome: string; note: string; tapId: string; at: number } | null>(null);
  const quickCall = useDeferredCall<{ outcome: CallOutcomeKey; note: string }>((item) => {
    const again = unsaved.current?.outcome === item.outcome && Date.now() - unsaved.current.at < SAME_CALL_MS ? unsaved.current : null;
    const tap = again ?? { ...item, tapId: crypto.randomUUID(), at: Date.now() };
    unsaved.current = tap;
    sendLeadCall(leadId, { ...item, tapId: tap.tapId }).then((res) => {
      if ("error" in res) { failed(res.error, item.outcome); return; }
      if (unsaved.current === tap) unsaved.current = null;
      clearPending(item.outcome);
      noteLogged("repeated" in res ? tap.note : item.note); // keeps what was typed since the click
      router.refresh();
    }).catch(() => failed("Saving failed: try again", item.outcome));
  });

  // A log that never got its answer (tab killed mid-write): tell, never replay (append-only).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(pendingKey);
      if (!raw) return;
      const p = JSON.parse(raw) as { outcome: string; at: number };
      if (Date.now() - p.at > 10_000) {
        sessionStorage.removeItem(pendingKey);
        toast({ body: `The call may not have been saved: ${en(callOutcomeLabel(p.outcome))}. Check the history.`, type: "error", autoHideDuration: 15000 });
      }
    } catch { /* unreadable: ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** False: the same result is waiting already, nothing new was started. */
  return function log(outcome: "no_answer" | "wrong_number", label: string, note: string): boolean {
    if (!quickCall.schedule(outcome, { outcome, note: note.trim() || label })) return false;
    try { sessionStorage.setItem(pendingKey, JSON.stringify({ outcome, at: Date.now() })); } catch { /* storage blocked */ }
    let close = () => {};
    const undo = () => {
      if (quickCall.cancel(outcome)) { clearPending(outcome); say(null); } else toast({ body: "Already saved", autoHideDuration: 3000 });
      close();
    };
    close = toast({ body: `Saved: ${en(label)}`, autoHideDuration: DEFER_MS, endContent: <AButton variant="ghost" size="sm" label="Undo" onClick={undo} /> });
    quickCall.bindDismiss(outcome, close);
    say({ note: `Saved: ${en(label)}.` });
    return true;
  };
}
