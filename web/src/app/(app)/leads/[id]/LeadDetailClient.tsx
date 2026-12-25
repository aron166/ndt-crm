"use client";

import { useCallNote } from "./useCallNote";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, Maximize2, X } from "lucide-react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { boardHref } from "../view";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Button as AButton } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import { useDeferredCall, DEFER_MS } from "./v2/useDeferredCall";
import { sendLeadCall } from "@/lib/quick-call";
import { DEFAULT_TRANSITIONS, offerTypeOf } from "@/lib/leads/lifecycle";
import { SendEmailModal } from "@/components/SendEmailModal";
import { getWinOffer, moveLead, setLeadOutcomeAction, deleteLead, assignLeadAction, logLeadCall } from "@/app/actions/leads";
import { LeadEditModal } from "./LeadEditModal";
import { ScheduleCallDialog } from "./ScheduleCallDialog";
import { OfferForm } from "./OfferForm";
import { LeadQualificationPanel } from "./LeadQualificationPanel";
import { leadPhones } from "@/lib/leads/lead-phone";
import { CallOutcomeModal } from "../CallOutcomeModal";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import type { QualificationQuestion, AnswerSources, QuestionSet } from "@/lib/leads/qualification";
import type { ScriptVariant } from "@/lib/leads/scripts";
import { callEndsJob, callOutcomeLabel, callResultsFor, type CallOutcomeKey, type LeadOutcome } from "@/lib/leads/outcomes";
import type { BookingKind } from "@/lib/booking/priority";
import { acceptOnWin, bookingEvent, bookingFor, bookingKinds, END_JOB_CONFIRM, nextMoves, offerLabel, openVisits, wonConfirm, type DealFacts, type Move } from "@/lib/leads/next-move";
import { acceptLeadOfferAction, markLeadOfferSentAction, sendLeadOfferAction } from "@/app/actions/offers";
import { markLeadInvoicedAction } from "@/app/actions/documents";
import { buildTimeline } from "@/lib/leads/timeline";
import { isAutoOutcome } from "@/lib/calls/auto-outcome";
import { formatRelativeTime, fullName } from "@/lib/utils";
import { formatMinutes } from "@/lib/leads/first-contact";
import { OpenTasks, type OpenTask } from "./detail/OverviewTab";
import { Header } from "./v2/Header";
import { Moves } from "./v2/Moves";
import { NextStepStrip } from "./detail/NextStepStrip";
import { Fold } from "./v2/Fold";
import { Timeline } from "./v2/Timeline";
import { Details, sourceRows, type Fact } from "./v2/Details";
import { CallMode, type CallAnswer } from "./v2/CallMode";
import { CallGuidePanel } from "./v2/CallGuidePanel";
import { callGuide } from "@/lib/leads/call-guide";
import { sourceLabel } from "../table/rows";
import { Asked } from "./v2/Asked";
import { BookingDrawer } from "./v2/BookingDrawer";
import s from "./v2/lead2.module.css";
import { TIER_LABEL, isTier } from "@/lib/leads/tier";
import { isMachineSale } from "@/lib/leads/machine-sales";
import { contradicts, KIND_LABEL, kindOf, kindTargets } from "@/lib/leads/kinds";

export interface Interaction {
  id: number;
  type: string | null;
  direction: string | null;
  notes: string | null;
  outcome: string | null;
  occurredAt: string | Date;
  leadId?: number | null;
  person: { id: number; firstName: string | null; lastName: string | null } | null;
  user?: { name: string } | null;
  autoConfidence: number | null;
  supersedesInteractionId?: number | null;
}

export interface AuditEntry {
  id: number;
  action: string;
  occurredAt: string | Date;
  changes: unknown;
}

interface Lead {
  id: number;
  status: string | null;
  message: string | null;
  lostReason: string | null;
  outcome: string;
  assignedToId: number | null;
  estimatedValue: number | null;
  receivedDate: string | Date | null;
  createdAt: string | Date;
  convertedDealId: number | null;
  customFields: Record<string, unknown> | null;
  offerType?: string | null;
  intent?: string | null;
  companyId: number | null;
  campaign: string | null;
  source: string | null;
  sourceApp: string | null;
  subject: string | null;
  serviceInterest: string | null;
  tier: string | null;
  nextAction: string | null;
  nextDue: string | Date | null;
  attempts: number;
  company: { id: number; name: string; city: string | null; website: string | null } | null;
  contact: {
    id: number; role: string | null; email: string | null; phone: string | null;
    person: { id: number; firstName: string | null; lastName: string | null; email: string | null; phone: string | null } | null;
  } | null;
}

type BookingCtx = { kind: BookingKind; event?: string; to?: string };

/** "Rögzítve: …" with an undo button. Returns the function that closes it. */
function undoToast(toast: ReturnType<typeof useToast>, body: string, onUndo: () => void): () => void {
  let close = () => {};
  const endContent = <AButton variant="ghost" size="sm" label="Visszavonás" onClick={() => { onUndo(); close(); }} />; // PROPOSAL copy
  close = toast({ body, autoHideDuration: DEFER_MS, endContent });
  return close;
}

/** Past this a second tap is a second call. */
const SAME_CALL_MS = 10 * 60_000;

export function LeadDetailClient({
  lead, firstContactMin, interactions, auditEntries, statusHistory, datedTasks, offers, documents, statuses, users, openTasks,
  questions, qualification, answerSources, questionSets, scriptVariants, callTypeCounts, offersPanel, keyFacts, leadOpen, deal, check, closeHref, caller, edits,
}: {
  edits?: { id: number; at: string | Date; changes: unknown; actorUserId: number | null; actorAgentId: string | null }[];
  /** Who is signed in: the script introduces them. */
  caller?: string | null;
  /** Set when the lead is open beside the table: where the table is without it. */
  closeHref?: string;
  lead: Lead;
  firstContactMin: number | null;
  interactions: Interaction[];
  auditEntries: AuditEntry[];
  statusHistory: { id: number; fromStatus: string | null; toStatus: string; event: string; at: string | Date; actorUser: { name: string } | null }[];
  datedTasks: { id: number; title: string; type: string | null; status: string; dueDate: string | Date | null }[];
  offers: { id: number; quoteNumber: string; status: string; createdAt: string | Date; sentAt: string | Date | null; acceptedAt: string | Date | null }[];
  documents: { id: number; kind: string; number: string; createdAt: string | Date }[];
  statuses: LeadStatusDef[];
  users: { id: number; name: string }[];
  openTasks: OpenTask[];
  questions: QualificationQuestion[];
  qualification: Record<string, string>;
  answerSources: AnswerSources;
  questionSets: QuestionSet[];
  scriptVariants: ScriptVariant[];
  callTypeCounts: { callType: string | null; count: number }[];
  offersPanel: React.ReactNode;
  keyFacts: Fact[];
  leadOpen: boolean;
  deal: DealFacts;
  /** The question on top while the reply waits for a check. */
  check?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const calling = params.get("mode") === "call";
  const tab = params.get("tab");
  const status = lead.status ?? "new";
  const [moveTarget, setMoveTarget] = useState<string | null>(null);
  const [assignedTo, setAssignedTo] = useState(String(lead.assignedToId ?? ""));
  const [editing, setEditing] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const { note: callNote, type: setCallNote, logged: noteLogged } = useCallNote(lead.id);
  // Non-null while the modal is open to correct THAT auto-derived interaction.
  const [correcting, setCorrecting] = useState<number | null>(null);
  // ?book=1 (from the board / drive "Időpontot foglaltunk" outcome) opens the drawer on arrival.
  // Same kind / event / stage the outcome pad uses, so the stage move still happens.
  const [booking, setBooking] = useState<BookingCtx | null>(() => {
    if (params.get("book") !== "1") return null;
    return bookingFor(lead.status ?? "new");
  });
  // Old ?tab=overview / ?tab=offers deep links land with the details open.
  const [detailsOpen, setDetailsOpen] = useState(tab === "overview");
  const [actionError, setActionError] = useState<string | null>(null);
  // An outcome note, not an error: booked, but the stage stays (the kind did not match the suggestion).
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [offering, setOffering] = useState(tab === "offers");
  const [scheduling, setScheduling] = useState(false);
  const [picking, setPicking] = useState(false);
  const moveLock = useRef(false);
  const [outcomePending, startOutcome] = useTransition();
  const [assignPending, startAssign] = useTransition();
  const [movePending, startMove] = useTransition();
  const [callPending, startCall] = useTransition();
  const [deleting, startDelete] = useTransition();
  // A lost lead stays workable: call log allowed, it can be reopened.
  const { outcome, convertedDealId: converted } = lead;
  const closed = outcome === "won" || converted !== null;

  const person = lead.contact?.person;
  const personName = person ? fullName(person.firstName, person.lastName) : null;
  const cf = lead.customFields ?? {};
  const contactName = personName || (cf.contact_name as string | undefined) || null;
  const email = lead.contact?.email ?? person?.email ?? (cf.contact_email as string | undefined) ?? null;
  const [phone = null, otherPhone = null] = leadPhones(lead);
  const displayName = lead.company?.name ?? contactName ?? lead.subject ?? "Névtelen";
  const kind = kindOf({ status, outcome: lead.outcome, workDone: deal.signed, offerOut: deal.out != null });
  const ownerName = users.find((u) => String(u.id) === assignedTo)?.name ?? null;

  const stageLabels = Object.fromEntries(statuses.map((x) => [x.key, x.label]));
  const timeline = buildTimeline({ edits, users, interactions, auditEntries, statusHistory, tasks: datedTasks, offers, documents, lead, stageLabels });
  const autoPct: Record<string, number> = {};
  for (const r of interactions) if (r.leadId === lead.id && isAutoOutcome(r)) autoPct[`i-${r.id}`] = Math.round((r.autoConfidence ?? 0) * 100);

  const moves = nextMoves(closed ? "won" : status, { ...deal, hasPhone: !!phone, hasEmail: !!email });
  // Every stage the rules allow from here, except "offer_sent": only sending the offer leads there; the dialog collects a reason where one is needed.
  const stageTargets = kindTargets(kind, [...new Set(DEFAULT_TRANSITIONS.filter((x) => x.from === status && x.to !== status && x.to !== "offer_sent").map((x) => x.to))]);
  // A form slug ("service_concrete") is already a label in the key facts; only free text belongs here.
  const rawSubject = lead.serviceInterest || lead.subject;
  const subject = rawSubject && !/^[a-z0-9]+(_[a-z0-9]+)+$/.test(rawSubject) ? rawSubject : null;
  const fiveFacts: Fact[] = [
    { label: "Érkezett", value: formatRelativeTime(lead.receivedDate ?? lead.createdAt) },
    { label: "Első kontakt", value: firstContactMin != null ? `${formatMinutes(firstContactMin)} a beérkezés után` : "Még nincs kontakt" },
    ...keyFacts,
  ].slice(0, 5);
  const asked = lead.message?.trim() || subject;
  const allFacts: Fact[] = [
    { label: "Felelős", value: ownerName ?? "nincs" },
    ...(isTier(lead.tier) ? [{ label: "Besorolás", value: `${lead.tier} · ${TIER_LABEL[lead.tier]}` }] : []),
    ...(subject ? [{ label: "Tárgy", value: subject }] : []), ...fiveFacts, ...keyFacts.slice(3)];

  function setMode(call: boolean) {
    const q = new URLSearchParams(params.toString());
    if (call) q.set("mode", "call"); else q.delete("mode");
    router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false });
  }

  function openDetails(anchor: string) {
    setDetailsOpen(true);
    setTimeout(() => {
      const el = document.getElementById(anchor);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (el instanceof HTMLSelectElement) el.focus();
    }, 60);
  }

  /** Run a write of the main block: one at a time, its error or note shown right there. */
  function run(write: () => Promise<{ error: string } | { success: true; warning?: string } | { success: boolean }>) {
    if (moveLock.current) return;
    moveLock.current = true;
    setActionError(null); setActionNote(null);
    startMove(async () => {
      try {
        const res = await write();
        if ("error" in res) setActionError(res.error);
        else if ("warning" in res && res.warning) setActionNote(res.warning);
        router.refresh();
      } catch {
        setActionError("Nem sikerült menteni. Próbáld újra."); // PROPOSAL copy
      } finally {
        moveLock.current = false;
      }
    });
  }

  /** Asks about the offer that is out now, not when the page loaded, and sends back what the question named. */
  function win() {
    run(async () => {
      const now = await getWinOffer(lead.id);
      if ("error" in now) return now;
      if (!confirm(wonConfirm(now.stage, now.out))) return { success: false };
      return setLeadOutcomeAction(lead.id, "won", null, acceptOnWin(now.stage, now.out));
    });
  }

  function runNext(m: Move) {
    setActionError(null); setActionNote(null);
    switch (m.kind) {
      case "call": return setMode(true);
      case "email": return setEmailing(true);
      case "contact": return router.push(person ? `/persons/${person.id}` : lead.company ? `/companies/${lead.company.id}` : `/leads/${lead.id}?tab=overview`);
      case "schedule": return setScheduling(true);
      case "offer": return setOffering(true);
      case "offer_sent": return deal.draft ? run(() => markLeadOfferSentAction(deal.draft!.id)) : undefined;
      case "offer_settle": return deal.out ? run(() => markLeadOfferSentAction(deal.out!.id)) : undefined;
      case "offer_email":
        // PROPOSAL copy
        if (!deal.draft || !confirm(`Elküldöd az ajánlatot (${offerLabel(deal.draft)}) e-mailben ide: ${email}?`)) return;
        return run(async () => {
          const res = await sendLeadOfferAction(deal.draft!.id);
          return "unsure" in res && typeof res.unsure === "string" && confirm(res.unsure) ? sendLeadOfferAction(deal.draft!.id, true) : res;
        });
      case "accept": return deal.out ? run(() => acceptLeadOfferAction(deal.out!.id)) : run(() => moveLead(lead.id, m.to!, { event: m.event, acceptQuoteId: null }));
      case "booking": return setBooking({ kind: m.bookingKind ?? "single_machine_demo", event: m.event, to: m.to });
      case "signoff": return router.push(`/leads/${lead.id}/signoff`);
      case "invoiced": return run(() => markLeadInvoicedAction(lead.id));
      case "move":
        return m.to === "won" ? win() : run(() => moveLead(lead.id, m.to!, { event: m.event, ...(m.visitId ? { visitTaskId: m.visitId } : {}) }));
    }
  }

  // One click logs these two; the write is deferred so Undo can cancel it (interactions are append-only).
  const toast = useToast();
  const pendingKey = `pendingCall:${lead.id}`;
  // Only deletes the record of the same outcome, so an earlier commit cannot remove a later one's record.
  const clearPending = (outcome: string) => {
    try {
      const raw = sessionStorage.getItem(pendingKey);
      if (raw && (JSON.parse(raw) as { outcome: string }).outcome === outcome) sessionStorage.removeItem(pendingKey);
    } catch { /* storage blocked or unreadable */ }
  };
  // Global toast: still shown if the page was left before the write finished. On the page the "Rögzítve" line must go too.
  const failed = (msg: string, outcome: string) => { clearPending(outcome); setActionNote(null); setActionError(`A hívás nem mentődött el: ${msg}`); toast({ body: msg, type: "error", autoHideDuration: 10000 }); };
  // A tap whose answer was lost may be saved already: the same result tapped again soon is that call, so it keeps its id.
  const unsaved = useRef<{ outcome: string; note: string; tapId: string; at: number } | null>(null);
  const quickCall = useDeferredCall<{ outcome: CallOutcomeKey; note: string }>((item) => {
    const again = unsaved.current?.outcome === item.outcome && Date.now() - unsaved.current.at < SAME_CALL_MS ? unsaved.current : null;
    const tap = again ?? { ...item, tapId: crypto.randomUUID(), at: Date.now() };
    unsaved.current = tap;
    sendLeadCall(lead.id, { ...item, tapId: tap.tapId }).then((res) => {
      if ("error" in res) { failed(res.error, item.outcome); return; }
      if (unsaved.current === tap) unsaved.current = null;
      clearPending(item.outcome);
      noteLogged("repeated" in res ? tap.note : item.note); // keeps what was typed since the click
      router.refresh();
    }).catch(() => failed("Mentés sikertelen: próbáld újra", item.outcome));
  });

  // A log that never got its answer (tab killed mid-write): tell, never replay (append-only).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(pendingKey);
      if (!raw) return;
      const p = JSON.parse(raw) as { outcome: string; at: number };
      if (Date.now() - p.at > 10_000) {
        sessionStorage.removeItem(pendingKey);
        const label = callOutcomeLabel(p.outcome);
        toast({ body: `Előfordulhat, hogy a hívás nem mentődött el: ${label}. Ellenőrizni kell a történetben.`, type: "error", autoHideDuration: 15000 }); // PROPOSAL copy
      }
    } catch { /* unreadable: ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ?book=1 is consumed here.
  useEffect(() => {
    if (params.get("book") === "1") {
      const q = new URLSearchParams(params.toString());
      q.delete("book");
      router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function quickLog(k: "no_answer" | "wrong_number") {
    setActionError(null);
    const label = answerLabel(k);
    const item = { outcome: k, note: callNote.trim() || label };
    if (!quickCall.schedule(k, item)) return;
    try { sessionStorage.setItem(pendingKey, JSON.stringify({ outcome: k, at: Date.now() })); } catch { /* storage blocked */ }
    const dismiss = undoToast(toast, `Rögzítve: ${label}`, () => {
      if (quickCall.cancel(k)) { clearPending(k); setActionNote(null); } else toast({ body: "Már elmentve", autoHideDuration: 3000 });
    });
    quickCall.bindDismiss(k, dismiss);
    setMode(false);
    setActionNote(`Rögzítve: ${label}.`); // PROPOSAL copy
  }

  const answerLabel = (k: CallOutcomeKey) => callResultsFor(status).find((o) => o.key === k)?.label ?? callOutcomeLabel(k);

  /** One tap on a call result. Whatever it was, the page is back on the next step afterwards. */
  function answer(a: CallAnswer) {
    const k = a.outcome;
    if (callEndsJob(status, k) && !confirm(END_JOB_CONFIRM)) return;
    setActionError(null); setActionNote(null);
    if (k === "no_answer" || k === "wrong_number") { quickLog(k); return; }
    // Never booked by the tap itself: the drawer finds the time, then the call is logged against it.
    if (k === "meeting_booked") { setBooking(bookingFor(status)); return; }
    startCall(async () => {
      try {
        const res = await logLeadCall(lead.id, { ...a, note: callNote.trim() || answerLabel(k), ...(k === "offer_accepted" ? { acceptQuoteId: deal.out?.id ?? null } : {}) });
        if ("error" in res) { setActionError(res.error); return; }
        noteLogged();
        setMode(false);
        if (k === "wants_offer") setOffering(true); else setActionNote(res.warning ?? `Rögzítve: ${answerLabel(k)}.`); // PROPOSAL copy
        router.refresh();
      } catch {
        setActionError("Nem sikerült menteni a hívást. A jegyzet megmaradt, próbáld újra."); // PROPOSAL copy
      }
    });
  }

  // The drawer already booked: a failed log is retried with the same task id, never re-booked.
  function logBookedCall(taskId: number, note: string) {
    const fail = () => toast({
      body: "Lefoglalva, de a hívás rögzítése nem sikerült", type: "error", autoHideDuration: 15000,
      endContent: <AButton variant="ghost" size="sm" label="Rögzítés újra" onClick={() => logBookedCall(taskId, note)} />,
    });
    logLeadCall(lead.id, { outcome: "meeting_booked", note, existingBookingTaskId: taskId }).then((res) => {
      if ("error" in res) { fail(); return; }
      noteLogged();
      setMode(false);
      router.refresh();
    }).catch(fail);
  }

  function handleBooked(kind: BookingKind, taskId: number) {
    // The stage moved with the booking; after a call only the call itself is left to log.
    setBooking(null);
    if (calling) logBookedCall(taskId, callNote.trim() || "Időpontot foglaltunk");
    else if (booking?.event && !bookingEvent(booking, kind, false)) setActionNote("Lefoglalva; a szakasz nem változott."); // PROPOSAL copy
  }

  function handleDelete() {
    const label = lead.serviceInterest || lead.subject || `Lead #${lead.id}`;
    if (!confirm(`Biztosan törlöd ezt a leadet: "${label}"?\n\nA cég, a kapcsolattartó és az interakciók megmaradnak: csak a lead-kártya tűnik el.`)) return;
    startDelete(async () => {
      const res = await deleteLead(lead.id);
      if (res?.error) { alert(res.error); return; }
      router.push(back.href);
    });
  }

  function handleOutcome(next: LeadOutcome) {
    // Lost opens the move dialog so the user picks a Hungarian reason; cancel leaves the select as is.
    if (next === "lost") { setMoveTarget("lost"); return; }
    if (next === "won") { win(); return; }
    setActionError(null); setActionNote(null);
    startOutcome(async () => {
      const res = await setLeadOutcomeAction(lead.id, next);
      if ("error" in res) setActionError(res.error);
      else if (res.warning) setActionNote(res.warning);
      router.refresh();
    });
  }

  // Controlled so a failed assign visibly reverts (an uncontrolled select keeps the DOM value the server never took).
  function handleAssign(v: string) {
    const prev = assignedTo;
    setAssignedTo(v);
    startAssign(async () => {
      const res = await assignLeadAction(lead.id, v === "" ? null : Number(v));
      if ("error" in res) { setActionError(res.error); setAssignedTo(prev); }
      router.refresh();
    });
  }

  const from = params.get("from");
  // PROPOSAL copy
  const back = closeHref ? { href: closeHref, label: "Bezárás" }
    : from === "drive" ? { href: "/drive", label: "Vissza a hívólistához" }
    : from === "ma" ? { href: "/", label: "Vissza a mai listához" }
    : { href: from === "board" ? boardHref(params) : "/leads", label: "Vissza a leadekhez" };

  return (
    <div className={s.page} data-panel={closeHref ? "" : undefined}>
      {closeHref ? (
        <div className={s.panelBar}>
          {/* PROPOSAL copy */}
          <Link href={`/leads/${lead.id}`} className={s.back}><Maximize2 size={14} aria-hidden />Teljes oldal</Link>
          <Link href={closeHref} scroll={false} className={s.back}><X size={16} aria-hidden />Bezárás</Link>
        </div>
      ) : <Link href={back.href} className={s.back}><ArrowLeft size={14} aria-hidden />{back.label}</Link>}

      {/* PROPOSAL copy */}
      {contradicts({ status, outcome: lead.outcome }) && <p className={s.error} role="note">Az eredmény és a szakasz mást mond. Állítsd be a helyes szakaszt.</p>}

      {check}

      {/* The one block that is always open: who, what they want, what is next, one main button. */}
      <section className={s.top} aria-label="A lead és a következő lépés">
        <Header
          name={displayName}
          companyId={lead.company?.id ?? null}
          contactName={contactName}
          personHref={person ? `/persons/${person.id}` : null}
          role={lead.contact?.role ?? null}
          town={lead.company?.city ?? null}
          phone={phone}
          otherPhone={otherPhone}
          email={email}
          kind={kind}
          canMove={!closed && stageTargets.length > 0}
          onStage={() => setPicking(true)}
          canClose={status !== "lost" && !closed}
          deleting={deleting}
          more={calling || offering ? [] : moves.more}
          onRun={runNext}
          onEdit={() => setEditing(true)}
          onOwner={() => openDetails("lead-owner")}
          onClose={() => setMoveTarget("lost")}
          onDelete={handleDelete}
        />
        {asked && <Asked text={asked} />}
        {actionError && <p className={s.error} role="alert">{actionError}</p>}
        {actionNote && <p className={s.note} role="status">{actionNote}</p>}
        {calling && !closed ? (
          <CallMode
            guide={<CallGuidePanel leadId={lead.id} answers={qualification} known={questions.map((q) => q.slug)} guide={callGuide({
              kind, offerType: offerTypeOf(lead), source: sourceLabel(lead.source, lead.sourceApp), caller: caller ?? null,
              spoke: interactions.some((i) => i.leadId === lead.id && i.type === "call" && i.outcome && i.outcome !== "no_answer" && i.outcome !== "wrong_number"),
              offer: deal.out ? offerLabel(deal.out) : null,
            })} />}
            stage={status} accepts={deal.out ? offerLabel(deal.out) : deal.offers === 0} note={callNote} pending={callPending} onNote={setCallNote} onAnswer={answer} onCancel={() => setMode(false)} />
        ) : offering && !closed ? (
          <OfferForm leadId={lead.id} offerType={lead.offerType ?? null} needsCompany={lead.companyId == null} onCancel={() => setOffering(false)} onDone={() => { setOffering(false); router.refresh(); }} />
        ) : (
          <>
            {!closed && status !== "lost" && <NextStepStrip status={status} nextAction={lead.nextAction} nextDue={lead.nextDue} attempts={lead.attempts} />}
            {deal.draft && !closed && (
              <a className={s.link} href={`/leads/${lead.id}/offers/${deal.draft.id}/pdf`} target="_blank" rel="noreferrer">Kész az ajánlat, megnyitás (PDF)</a>
            )}
            <Moves moves={moves} phone={phone} pending={movePending} onRun={runNext} />
          </>
        )}
      </section>

      <Fold title="Ajánlatok és dokumentumok" count={offers.length + documents.length}>{offersPanel}</Fold>
      <Fold title="Történet" count={timeline.length} open={closeHref != null}>
        <Timeline items={timeline} phone={phone} autoPct={autoPct} onCorrect={closed ? undefined : setCorrecting} />
      </Fold>
      <Details
        open={detailsOpen}
        onToggle={setDetailsOpen}
        facts={allFacts}
        source={sourceRows({ sourceApp: lead.sourceApp, source: lead.source, campaign: lead.campaign, outcome, lostReason: lead.lostReason, customFields: lead.customFields })}
        callTypeCounts={callTypeCounts}
        users={users}
        assignedTo={assignedTo}
        assignPending={assignPending}
        onAssign={handleAssign}
        outcome={outcome}
        outcomePending={outcomePending || movePending}
        onOutcome={handleOutcome}
        converted={converted}
        website={lead.company?.website ?? null}
      >
        <section id="facts" className={s.section}>
          <h3 className={s.h3}>{/* PROPOSAL copy */}Amit tudunk</h3>
          <LeadQualificationPanel
            leadId={lead.id}
            questions={questions}
            qualification={qualification}
            answerSources={answerSources}
            campaign={lead.campaign}
            receivedDate={lead.receivedDate}
            sets={questionSets}
            machineSale={isMachineSale(lead)}
          />
        </section>
        <section id="tasks" className={s.section}>
          <h3 className={s.h3}>{/* PROPOSAL copy */}Nyitott feladatok</h3>
          <OpenTasks openTasks={openTasks} />
        </section>
      </Details>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{/* PROPOSAL copy */}Szakasz váltása</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {stageTargets.map((t) => (
              <Button key={t.kind} type="button" variant="outline" onClick={() => { setPicking(false); setMoveTarget(t.stage); }}>
                {KIND_LABEL[t.kind]}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {moveTarget && (
        <LeadMoveDialog
          leadId={lead.id}
          from={status}
          target={moveTarget}
          targetLabel={KIND_LABEL[kindOf({ status: moveTarget })]}
          onClose={() => setMoveTarget(null)}
          onMoved={() => { setMoveTarget(null); router.refresh(); }}
        />
      )}

      <BookingDrawer
        open={booking !== null}
        kind={booking?.kind ?? "single_machine_demo"}
        leadId={lead.id}
        leadOpen={leadOpen}
        openFor={(kind, now) => openVisits(status, kind, deal, now)}
        kinds={bookingKinds(booking ?? {}, calling)}
        eventFor={(kind) => booking ? bookingEvent(booking, kind, calling) : undefined}
        onClose={() => setBooking(null)}
        onBooked={handleBooked}
      />

      <ScheduleCallDialog leadId={lead.id} open={scheduling} onOpenChange={setScheduling} onSaved={(text) => { setActionNote(text); router.refresh(); }} />

      <SendEmailModal
        open={emailing}
        onClose={() => setEmailing(false)}
        companyId={lead.companyId}
        personId={person?.id ?? null}
        defaultTo={email ?? undefined}
        contextLabel={displayName}
      />

      {/* Only to correct a call the machine parsed; a call of our own is logged in the block above. */}
      <CallOutcomeModal
        open={correcting !== null}
        onClose={() => setCorrecting(null)}
        leadId={lead.id}
        stage={status}
        title={[personName, lead.company?.name].filter(Boolean).join(" · ") || null}
        stageDescription={statuses.find((x) => x.key === status)?.description ?? null}
        onLogged={() => { setCorrecting(null); router.refresh(); }}
        scriptVariants={scriptVariants}
        correctsInteractionId={correcting}
        onBook={(note) => { setCallNote(note); setCorrecting(null); setBooking(bookingFor(status)); }}
      />

      <LeadEditModal
        open={editing}
        onClose={() => setEditing(false)}
        onSaved={() => router.refresh()}
        initial={{
          id: lead.id,
          subject: lead.subject,
          serviceInterest: lead.serviceInterest,
          source: lead.source,
          estimatedValue: lead.estimatedValue,
          message: lead.message,
          lostReason: lead.lostReason,
          companyId: lead.companyId,
          companyName: lead.company?.name ?? null,
          campaign: lead.campaign,
        }}
      />
    </div>
  );
}
