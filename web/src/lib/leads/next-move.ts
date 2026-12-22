import { DEFAULT_TRANSITIONS, findTransition } from "./lifecycle";
import { BOOKING_KINDS, type BookingKind } from "@/lib/booking/priority";
import { budapestDay } from "@/lib/day";

// The lead page's one answer to "what do I do now". Pure: the stage and the facts of the deal pick one main
// move and at most two quiet ones; the stage rules (DEFAULT_TRANSITIONS) give the target stage of an event.

export type MoveKind =
  | "call" | "email" | "contact" | "schedule" | "offer" | "offer_sent" | "offer_settle" | "offer_email" | "accept"
  | "booking" | "signoff" | "invoiced" | "move";

/** One offer, the way a button names it. */
export interface OfferRef { id: number; number: string; net: number; accepted?: boolean }
export const offerLabel = (o: OfferRef) => `${o.number}, nettó ${new Intl.NumberFormat("hu-HU").format(o.net)} Ft`; // PROPOSAL copy

export interface Move {
  key: string;
  label: string;
  kind: MoveKind;
  /** Second line of the button: which offer it is about. */
  hint?: string;
  /** Stage event to run now, or after the booking succeeds. */
  event?: string;
  /** Target stage of the event, from the transition table. */
  to?: string;
  bookingKind?: BookingKind;
  /** The visit this step closes as held; the hint names it. */
  visitId?: number;
}

/** An open visit: its task and its start, in ms. */
export interface Visit { id: number; at: number }

const VISIT_FMT = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const visitLabel = (v: Visit) => VISIT_FMT.format(v.at);

/** What the current job's papers and visits say (lib/leads/deal.ts reads them). */
export interface DealFacts {
  /** Offers made for this job, in any state. */
  offers: number;
  /** The offer in the customer's hand: accepted, else the one that went out last. */
  out: OfferRef | null;
  /** Made after that one and not handed over yet. */
  draft: OfferRef | null;
  /** The job has an open visit, ahead or already past. */
  visitBooked: boolean;
  /** The open site visits of this job and the open demos, latest first. */
  visits: Visit[];
  demos: Visit[];
  signed: boolean;
  invoiced: boolean;
  /** A rental or a machine sale has no site visit and no completion sheet. */
  onSite: boolean;
}
export type MoveFacts = DealFacts & { hasPhone: boolean; hasEmail: boolean };

/** One main button, at most two quiet ones; the rest of what can be done waits in the "..." menu. */
export interface NextMoves { main: Move | null; quiet: Move[]; more: Move[] }

export const PAYMENT_STEP = "Fizetés ellenőrzése"; // PROPOSAL copy
export const INVOICE_TASK = "Számla kiállítása";
/** lead_status_history event: the invoice of the current job went out. */
export const INVOICE_SENT_EVENT = "invoice_sent";

// PROPOSAL copy: every label
const CALL: Move = { key: "call", label: "Hívás", kind: "call" };
const SCHEDULE: Move = { key: "schedule", label: "Hívás ütemezése", kind: "schedule" };
const EMAIL: Move = { key: "email", label: "E-mail írása", kind: "email" };
const SIGN: Move = { key: "signoff", label: "Munka kész, aláíratás", kind: "signoff" };

const BEFORE_OFFER = ["new", "contacting", "discovery_booked", "qualified"];
const CAN_SEND = [...BEFORE_OFFER, "offer_sent", "demo_booked", "demo_done"];

export function nextMoves(stage: string, f: MoveFacts, now: number = Date.now()): NextMoves {
  const move = (key: string, label: string, event: string): Move[] => {
    const t = findTransition(DEFAULT_TRANSITIONS, stage, event);
    return t ? [{ key, label, kind: "move", event, to: t.to }] : [];
  };
  const book = (label: string, bookingKind: BookingKind, event?: string): Move => ({
    key: "booking", label, kind: "booking", bookingKind,
    ...(event ? { event, to: findTransition(DEFAULT_TRANSITIONS, stage, event)?.to } : {}),
  });
  // Without a number the way to reach them comes first.
  const reach: Move = f.hasPhone ? CALL : f.hasEmail ? EMAIL : { key: "contact", label: "Telefonszám megadása", kind: "contact" };
  const pick = (main: Move, ...rest: Move[]): NextMoves => {
    const seen = new Set([main.key]);
    const others = [...rest, ...(f.hasEmail ? [EMAIL] : []), SCHEDULE].filter((m) => !seen.has(m.key) && seen.add(m.key));
    // Writing a mail and planning a call are always possible, so they never push out a step of this stage.
    const quiet = others.filter((m) => rest.some((r) => r.key === m.key)).slice(0, 2);
    return { main, quiet, more: others.filter((m) => !quiet.includes(m)) };
  };

  const offer: Move = { key: "offer", label: f.out || f.draft ? "Új ajánlat" : "Ajánlat készítése", kind: "offer" };
  const yes = stage === "demo_done" ? "order_placed" : "offer_accepted";
  // Said yes to a named offer. One made before offers were kept here has no name; one that never went out cannot be accepted.
  const accept: Move[] = (stage === "offer_sent" || stage === "demo_done") && (f.out || f.offers === 0)
    ? [{ key: "accept", label: "Elfogadta", kind: "accept", event: yes, to: findTransition(DEFAULT_TRANSITIONS, stage, yes)?.to, ...(f.out ? { hint: offerLabel(f.out) } : {}) }] : [];
  const held = heldVisit(f.demos, now);
  const demoDone = move("demo-done", "Demó megvolt", "demo_delivered").map((m) => (held ? { ...m, visitId: held.id, hint: visitLabel(held) } : m));
  const demo = book("Demó foglalása", "single_machine_demo", stage === "offer_sent" ? "demo_booked" : undefined);

  // An offer that is made but not out yet is the next thing to do, whatever the stage says.
  if (f.draft && CAN_SEND.includes(stage)) {
    return pick({ key: "offer-sent", label: "Elküldtem", kind: "offer_sent", hint: offerLabel(f.draft) }, reach, ...demoDone,
      ...(f.hasEmail ? [{ key: "offer-email", label: "Küldés e-mailben", kind: "offer_email" } as Move] : []), ...accept, offer);
  }
  // The offer is out but the stage did not follow (marked on the Ajánlatok page, or the move failed after the mail).
  if (f.out && BEFORE_OFFER.includes(stage)) {
    return pick({ key: "offer-settle", label: "Az ajánlat már kiment", kind: "offer_settle", hint: offerLabel(f.out) }, reach, offer);
  }

  switch (stage) {
    case "new":
    case "contacting":
      return pick(reach, offer, SCHEDULE);
    case "recall":
      return pick(reach, SCHEDULE);
    case "discovery_booked":
      return pick(reach, ...move("meeting-fit", "Megvolt, ajánlatot kér", "meeting_done_fit"), ...move("meeting-no-show", "Nem jelent meg", "meeting_no_show"), book("Új időpont", "job"));
    case "qualified":
      return pick(offer, reach, demo);
    case "offer_sent":
      return pick(reach, ...accept, offer, demo);
    case "demo_booked":
      return pick(demoDone[0], reach, book("Új időpont", "single_machine_demo"), offer);
    case "demo_done":
      return pick(reach, ...accept, offer);
    case "ordered": {
      const paid = move("won", "Kifizette, lezárás", "order_won");
      if (f.invoiced) return pick(paid[0], reach);
      if (f.signed || !f.onSite) return pick({ key: "invoiced", label: "Számla kiküldve", kind: "invoiced" }, reach, ...paid);
      return f.visitBooked
        ? pick(SIGN, reach, book("Új időpont", "job"))
        : pick(book("Időpont foglalása", "job"), reach, SIGN);
    }
    case "lost":
      return { main: move("reopen", "Újranyitás", "lead_reopened")[0], quiet: f.hasPhone ? [CALL] : [], more: [] };
    case "won":
      return { main: null, quiet: [], more: [] };
    // A stage the tenant added: no rules of its own, but the lead is still open.
    default:
      return pick(reach, SCHEDULE);
  }
}

/** Stages where "Nyert" means they said yes to the offer that is out. From any other it may be one they refused. */
export const winAccepts = (stage: string | null) => stage === "offer_sent" || stage === "demo_done" || stage === "ordered";

/** The offer that "Nyert" is about: the question names it and the answer carries it back; null = there was none. */
export const acceptOnWin = (stage: string | null, out: OfferRef | null) => (out && (winAccepts(stage) || out.accepted) ? out.id : null);

/** What closing a lead as won asks first, on the lead page and on the board. PROPOSAL copy. */
export function wonConfirm(stage: string | null, out: OfferRef | null): string {
  const offer = !out ? "" : acceptOnWin(stage, out) ? ` Az elfogadott ajánlat: ${offerLabel(out)}.` : ` A kiküldött ajánlat (${offerLabel(out)}) nem lesz elfogadva.`;
  return `${stage === "ordered" ? "Kifizette, és megnyertként lezárod" : "Megnyertként lezárod"} a leadet?${offer} Ezt nem lehet visszavonni.`;
}

/** Leaving an order other than by payment ends the job: its papers stay with it, the next offer starts a new one. */
export const endsJob = (from: string | null, to: string) => from === "ordered" && to !== "ordered" && to !== "won";
export const END_JOB_CONFIRM = "Ezzel véget ér a megrendelt munka: az ajánlata, a megrendelője és a számlája lezárt munkaként marad meg, a következő ajánlat új munkát kezd. Folytatod?"; // PROPOSAL copy

/**
 * What a new booking of this kind does to the open visits. It takes the place of `old`: where the stage waits for a visit,
 * whenever that was; elsewhere only one still ahead, since one whose time passed may have taken place. `keep` = the others
 * still ahead: the booking names them, so the server can refuse when there is one the person did not see.
 */
export function openVisits(stage: string, kind: BookingKind, f: Pick<DealFacts, "visits" | "demos">, now: number): { old: Visit | null; keep: number[] } {
  const all = kind === "job" ? f.visits : f.demos;
  const waits = stage === "ordered" ? kind === "job" : stage === "demo_booked" || stage === "discovery_booked";
  const old = all[0] && (waits || all[0].at > now) ? all[0] : null;
  return { old, keep: all.filter((v) => v !== old && v.at > now).map((v) => v.id) };
}

/** The visit that was held when someone says so: the latest one that starts today (Budapest) or earlier. */
export const heldVisit = <V extends Visit>(visits: V[], now: number): V | null =>
  visits.filter((v) => budapestDay(new Date(v.at)) <= budapestDay(new Date(now))).sort((a, b) => b.at - a.at)[0] ?? null;

/** The kinds the drawer offers. A call that books on an offer that is out moves the lead to the demo, so no site visit there. */
export const bookingKinds = (b: { event?: string }, calling: boolean) => BOOKING_KINDS.filter((k) => !(calling && b.event === "demo_booked" && k === "job"));

/** The stage step a booking carries. After a call every kind does; from a button a demo for a demo, a site visit for a site visit. */
export const bookingEvent = (b: { kind: BookingKind; event?: string }, kind: BookingKind, calling: boolean) =>
  calling || (kind === "job") === (b.kind === "job") ? b.event : undefined;

/** What "Időpontot kér" on a call books in this stage: a demo once an offer is out, else the first visit. */
export function bookingFor(stage: string): { kind: BookingKind; event?: string; to?: string } {
  const event = stage === "offer_sent" ? "demo_booked" : "call_meeting_booked";
  const t = findTransition(DEFAULT_TRANSITIONS, stage, event);
  const kind: BookingKind = ["qualified", "offer_sent", "demo_booked"].includes(stage) ? "single_machine_demo" : "job";
  return t ? { kind, event, to: t.to } : { kind };
}

/** Quick answers to "when should I call": the next working moments, never a night or a weekend. */
export function callbackChoices(now: Date): { label: string; day: string; time: string }[] {
  const wall = (d: Date) => {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    return { day: p, weekday: new Date(`${p}T00:00:00Z`).getUTCDay() };
  };
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", hourCycle: "h23" }).format(now));
  const ahead = (days: number) => {
    let at = new Date(now.getTime() + days * 86_400_000);
    while ([0, 6].includes(wall(at).weekday)) at = new Date(at.getTime() + 86_400_000);
    return wall(at).day;
  };
  const today = wall(now);
  const list: { label: string; day: string; time: string }[] = [];
  // PROPOSAL copy
  if (hour < 14 && ![0, 6].includes(today.weekday)) list.push({ label: "Ma 15:00", day: today.day, time: "15:00" });
  const next = ahead(1);
  const tomorrow = wall(new Date(now.getTime() + 86_400_000)).day === next;
  list.push({ label: tomorrow ? "Holnap 9:00" : "Hétfő 9:00", day: next, time: "09:00" });
  list.push({ label: "Egy hét múlva", day: ahead(7), time: "09:00" }, { label: "Egy hónap múlva", day: ahead(30), time: "09:00" });
  return list;
}
