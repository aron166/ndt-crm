"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@astryxdesign/core/Toast";
import { logInteraction } from "@/app/actions/interactions";
import { assignLeadAction, deleteLead, logLeadCall, moveLead, resumeLeadAction, setLeadOutcomeAction } from "@/app/actions/leads";
import { acceptOfferAction, markLeadOfferSentAction, sendLeadOfferAction } from "@/app/actions/offers";
import type { BookingKind } from "@/lib/booking/priority";
import { en } from "@/lib/en";
import { bookingEvent, bookingFor, offerLabel, type DealFacts, type Move } from "@/lib/leads/next-move";
import { callOutcomeLabel, callResultsFor, type CallOutcomeKey, type LeadOutcome } from "@/lib/leads/outcomes";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import type { AcceptedVia } from "@/lib/work/work";
import { useCallNote } from "../useCallNote";
import type { CallAnswer } from "./CallMode";
import type { Lead } from "./lead-types";
import { useBookedCall } from "./useBookedCall";
import { useQuickCall } from "./useQuickCall";

type Said = { error?: string; note?: string } | null;
type Written = { error: string } | { success: true; warning?: string } | { success: boolean };
export type Open = "stage" | "edit" | "email" | "schedule" | "pause" | null;

/** What is open on the page of an opportunity, and everything a button there does. */
export function useLead({ lead, deal, email, backHref }: { lead: Lead; deal: DealFacts; email: string | null; backHref: string }) {
  const router = useRouter(), pathname = usePathname(), params = useSearchParams(), toast = useToast();
  const status = lead.status ?? "new", person = lead.contact?.person ?? null;
  const mode = params.get("mode");
  /** "log": the call is over, so without the words to say. */
  const calling = mode === "call" || mode === "log" ? mode : null;
  const [said, say] = useState<Said>(null);
  const [open, setOpen] = useState<Open>(null);
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [assignedTo, setAssignedTo] = useState(String(lead.assignedToId ?? ""));
  const { note: callNote, type: setCallNote, logged: noteLogged } = useCallNote(lead.id);
  // Non-null while the modal is open to correct THAT auto-derived interaction.
  const [correcting, setCorrecting] = useState<number | null>(null);
  // ?book=1 (from the board, "a time was booked") opens the drawer on arrival, with the same kind, event and stage the call results use.
  const [booking, setBooking] = useState<{ kind: BookingKind; event?: string; to?: string } | null>(() => (params.get("book") === "1" ? bookingFor(status) : null));
  const [offering, setOffering] = useState<"offer" | "demo" | null>(params.get("tab") === "offers" ? "offer" : null);
  /** They said yes: the form that asks how. Set from a call it brings the note of the call. */
  const [accepting, setAccepting] = useState<{ via?: AcceptedVia; note?: string } | null>(null);
  const lock = useRef(false);
  const [moving, startMove] = useBusy(), [savingCall, startCall] = useBusy(), [savingNote, startNote] = useBusy();
  const [assigning, startAssign] = useBusy(), [ending, startOutcome] = useBusy(() => say({ error: NOT_SAVED })), [deleting, startDelete] = useBusy(() => say({ error: NOT_SAVED }));

  const quickLog = useQuickCall(lead.id, { say, noteLogged });
  const logBookedCall = useBookedCall(lead.id, () => { noteLogged(); setMode(null); router.refresh(); });

  function replace(change: (q: URLSearchParams) => void) {
    const q = new URLSearchParams(params.toString());
    change(q);
    router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false });
  }
  function setMode(to: "call" | "log" | null) { replace((q) => (to ? q.set("mode", to) : q.delete("mode"))); }
  useEffect(() => {
    if (params.get("book") === "1") replace((q) => q.delete("book"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** One write at a time, its error or note is said at the top of the page. */
  function run(write: () => Promise<Written>) {
    if (lock.current) return;
    lock.current = true;
    say(null);
    startMove(async () => {
      try {
        const res = await write();
        if ("error" in res) say({ error: res.error });
        else if ("warning" in res && res.warning) say({ note: en(res.warning)! });
        router.refresh();
      } catch { say({ error: "Could not save. Try again." }); } finally { lock.current = false; }
    });
  }

  /** The yes is confirmed: the job is made and the page goes on to it. A demo leaves the sale open, so there it stays here. */
  function accept(quoteId: number, proof: { via: AcceptedVia; note: string }) {
    run(async () => {
      const res = await acceptOfferAction(quoteId, proof);
      if ("error" in res) return res;
      if (proof.via === "call") noteLogged();
      setAccepting(null);
      if (res.warning) toast({ body: en(res.warning), type: "error", autoHideDuration: 15000 });
      if (deal.outs.find((o) => o.id === quoteId)?.demo) say({ note: "The demo is confirmed. Agree on a time for it." });
      else router.push(`/work/${res.workId}`);
      return { success: true };
    });
  }

  function runMove(m: Move) {
    say(null);
    switch (m.kind) {
      case "call": return setMode("call");
      case "email": return setOpen("email");
      case "contact": return router.push(person ? `/persons/${person.id}` : lead.company ? `/companies/${lead.company.id}` : `/leads/${lead.id}`);
      case "schedule": return setOpen("schedule");
      case "pause": return setOpen("pause");
      case "resume": return run(() => resumeLeadAction(lead.id));
      case "offer": return setOffering(m.demo ? "demo" : "offer");
      case "offer_sent": return deal.draft ? run(() => markLeadOfferSentAction(deal.draft!.id)) : undefined;
      case "offer_settle": return deal.out ? run(() => markLeadOfferSentAction(deal.out!.id)) : undefined;
      case "offer_email":
        if (!deal.draft || !confirm(`Send the offer (${offerLabel(deal.draft)}) by email to ${email}?`)) return;
        return run(async () => {
          const res = await sendLeadOfferAction(deal.draft!.id);
          return "unsure" in res && typeof res.unsure === "string" && confirm(res.unsure) ? sendLeadOfferAction(deal.draft!.id, true) : res;
        });
      case "accept": return setAccepting({});
      case "booking": return setBooking({ kind: m.bookingKind ?? "single_machine_demo", event: m.event, to: m.to });
      case "work": return router.push(`/work/${deal.demoWorkId}`);
      case "move":
        return m.event === "lead_reopened" ? setMoveTarget(m.to!) : run(() => moveLead(lead.id, m.to!, { event: m.event, ...(m.visitId ? { visitTaskId: m.visitId } : {}) }));
    }
  }

  const answerLabel = (k: CallOutcomeKey) => callResultsFor(status).find((o) => o.key === k)?.label ?? callOutcomeLabel(k);
  /** One tap on a call result. Whatever it was, the page is back on the next step afterwards. */
  function answer(a: CallAnswer) {
    const k = a.outcome;
    say(null);
    if (k === "no_answer" || k === "wrong_number") { if (quickLog(k, answerLabel(k), callNote)) setMode(null); return; }
    // Never booked by the tap itself: the drawer finds the time, then the call is logged against it.
    if (k === "meeting_booked") { setBooking(bookingFor(status)); return; }
    // A yes needs its proof first; the call is logged with it.
    if (k === "offer_accepted") { setMode(null); setAccepting({ via: "call", note: callNote.trim() }); return; }
    startCall(async () => {
      try {
        const res = await logLeadCall(lead.id, { ...a, note: callNote.trim() || answerLabel(k) });
        if ("error" in res) { say({ error: res.error }); return; }
        noteLogged();
        setMode(null);
        if (k === "wants_offer") setOffering("offer"); else say({ note: en(res.warning) ?? `Saved: ${en(answerLabel(k))}.` });
        router.refresh();
      } catch { say({ error: "Could not save the call. Your note is kept, try again." }); }
    });
  }

  function booked(kind: BookingKind, taskId: number) {
    // The stage moved with the booking; after a call only the call itself is left to log.
    setBooking(null);
    if (calling) logBookedCall(taskId, callNote.trim() || "Időpontot foglaltunk");
    else if (booking?.event && !bookingEvent(booking, kind, false)) say({ note: "Booked. The stage did not change." });
  }

  /** The words above the history, saved as a note of this opportunity. */
  function addNote() {
    const text = callNote.trim(), fd = new FormData();
    for (const [k, v] of Object.entries({ type: "note", notes: text, occurredAt: new Date().toISOString(), leadId: lead.id, companyId: lead.companyId, personId: person?.id })) if (v != null) fd.set(k, String(v));
    say(null);
    startNote(async () => {
      try {
        const res = await logInteraction(fd);
        if (res.error) { say({ error: res.error }); return; }
        noteLogged(text);
        router.refresh();
      } catch { say({ error: "Could not save the note. It is kept, try again." }); }
    });
  }

  function remove() {
    if (!confirm(`Delete this opportunity: "${lead.serviceInterest || lead.subject || `Lead #${lead.id}`}"?\n\nThe company, the people and the interactions are kept: only the opportunity is removed.`)) return;
    startDelete(async () => {
      const res = await deleteLead(lead.id);
      if (res?.error) { alert(res.error); return; }
      router.push(backHref);
    });
  }

  function setOutcome(next: LeadOutcome) {
    // Lost opens the move dialog so the reason is chosen; cancel leaves the select as is.
    if (next === "lost") { setMoveTarget("lost"); return; }
    if (status === "lost") { setMoveTarget("new"); return; } // opening it again asks why
    say(null);
    startOutcome(async () => {
      const res = await setLeadOutcomeAction(lead.id, next);
      if ("error" in res) say({ error: res.error });
      router.refresh();
    });
  }

  // Controlled so a failed assign visibly reverts (an uncontrolled select keeps the DOM value the server never took).
  function assign(v: string) {
    const was = assignedTo;
    say(null);
    setAssignedTo(v);
    startAssign(async () => {
      const res = await assignLeadAction(lead.id, v === "" ? null : Number(v)).catch(() => ({ error: NOT_SAVED }));
      if ("error" in res) { say({ error: res.error }); setAssignedTo(was); }
      router.refresh();
    });
  }

  return {
    status, calling, setMode, said, say, open, setOpen, moveTarget, setMoveTarget, assignedTo, assign, callNote, setCallNote, correcting, setCorrecting, booking, setBooking,
    offering, setOffering, accepting, setAccepting, moving, savingCall, savingNote, assigning, ending: ending || moving, deleting, accept, runMove, answer, booked, addNote, remove, setOutcome,
    refresh: () => router.refresh(),
  };
}
export type LeadState = ReturnType<typeof useLead>;
