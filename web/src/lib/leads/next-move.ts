import { DEFAULT_TRANSITIONS, findTransition } from "./lifecycle";
import { BOOKING_KINDS, isSiteVisit, type BookingKind } from "@/lib/booking/priority";
import { budapestDay } from "@/lib/day";

// The lead page's one answer to "what do I do now". Pure: the stage and the facts of the deal pick one main
// move and at most two quiet ones; the stage rules (DEFAULT_TRANSITIONS) give the target stage of an event.

export type MoveKind =
  | "call" | "email" | "contact" | "schedule" | "offer" | "offer_sent" | "offer_settle" | "offer_email" | "accept"
  | "booking" | "work" | "move" | "pause" | "resume";

/** One offer, the way a button names it. */
export interface OfferRef { id: number; number: string; net: number; /** For a demo: a yes to it does not end the sale. */ demo?: boolean }
export const offerLabel = (o: OfferRef) => `${o.demo ? "demo, " : ""}${o.number}, ${o.net === 0 ? "free" : `net ${new Intl.NumberFormat("en-GB").format(o.net)} Ft`}`;
/** For the Hungarian call script and stored or sent texts. */
export const offerLabelHu = (o: OfferRef) => `${o.number}, nettó ${new Intl.NumberFormat("hu-HU").format(o.net)} Ft`;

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
  /** "offer": the form opens on a demo. */
  demo?: boolean;
  /** The visit this step closes as held; the hint names it. */
  visitId?: number;
}

/** An open visit: its task and its start, in ms. */
export interface Visit { id: number; at: number }

const VISIT_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const visitLabel = (v: Visit) => VISIT_FMT.format(v.at);
/** For the sheet the customer signs. */
export const visitLabelHu = (v: Visit) => new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(v.at);

/** What the offers and visits of the sale say (lib/leads/deal.ts reads them). What was accepted is a job, with its own page. */
export interface DealFacts {
  /** The offer in the customer's hand: the one that went out last and was not accepted yet. */
  out: OfferRef | null;
  /** All of those, the last one first: they may have a demo and a main offer in hand. */
  outs: OfferRef[];
  /** Made after that one and not handed over yet. */
  draft: OfferRef | null;
  /** The open site visits and demos booked on the sale itself, latest first. */
  visits: Visit[];
  demos: Visit[];
  /** A demo they accepted that is not over: its booking and its end are on its own page. */
  demoWorkId: number | null;
}
export type MoveFacts = DealFacts & { hasPhone: boolean; hasEmail: boolean };

/** One main button, at most two quiet ones; the rest of what can be done waits in the "..." menu. */
export interface NextMoves { main: Move | null; quiet: Move[]; more: Move[] }

/** lead_status_history event from before jobs had their own record: the invoice went out. */
export const INVOICE_SENT_EVENT = "invoice_sent";

const CALL: Move = { key: "call", label: "Call", kind: "call" };
const SCHEDULE: Move = { key: "schedule", label: "Schedule a call", kind: "schedule" };
const PAUSE: Move = { key: "pause", label: "Pause until a date", kind: "pause" };
const RESUME: Move = { key: "resume", label: "Resume now", kind: "resume" };
const EMAIL: Move = { key: "email", label: "Write an email", kind: "email" };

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
  const reach: Move = f.hasPhone ? CALL : f.hasEmail ? EMAIL : { key: "contact", label: "Add a phone number", kind: "contact" };
  const pick = (main: Move, ...rest: Move[]): NextMoves => {
    const seen = new Set([main.key]);
    const others = [...rest, ...(f.hasEmail ? [EMAIL] : []), SCHEDULE, PAUSE].filter((m) => !seen.has(m.key) && seen.add(m.key));
    // Writing a mail, planning a call and pausing are always possible, so they never push out a step of this stage.
    const quiet = others.filter((m) => rest.some((r) => r.key === m.key)).slice(0, 2);
    return { main, quiet, more: others.filter((m) => !quiet.includes(m)) };
  };

  const offer: Move = { key: "offer", label: f.out || f.draft ? "New offer" : "Create an offer", kind: "offer" };
  // Said yes to a named offer that went out. That makes the job.
  const accept: Move[] = f.out ? [{ key: "accept", label: "Accepted", kind: "accept", hint: f.outs.length > 1 ? `${f.outs.length} offers are out` : offerLabel(f.out) }] : [];
  const held = heldVisit(f.demos, now);
  const demoDone = move("demo-done", "Demo held", "demo_delivered").map((m) => (held ? { ...m, visitId: held.id, hint: visitLabel(held) } : m));
  // A demo is an offer too, with a price or free: the yes to it makes a demo job, and there it gets its time.
  const demo: Move = { key: "offer-demo", label: "Offer a demo", kind: "offer", demo: true };

  // An offer that is made but not out yet is the next thing to do, whatever the stage says.
  if (f.draft && CAN_SEND.includes(stage)) {
    return pick({ key: "offer-sent", label: "I sent it", kind: "offer_sent", hint: offerLabel(f.draft) }, reach, ...demoDone,
      ...(f.hasEmail ? [{ key: "offer-email", label: "Send by email", kind: "offer_email" } as Move] : []), ...accept, offer);
  }
  // The offer is out but the stage did not follow (marked on the Ajánlatok page, or the move failed after the mail).
  if (f.out && BEFORE_OFFER.includes(stage)) {
    return pick({ key: "offer-settle", label: "The offer already went out", kind: "offer_settle", hint: offerLabel(f.out) }, reach, offer, ...accept);
  }

  switch (stage) {
    case "new":
    case "contacting":
      return pick(reach, offer, SCHEDULE);
    case "recall":
      return pick(reach, RESUME, ...accept);
    case "discovery_booked":
      return pick(reach, ...move("meeting-fit", "Held, wants an offer", "meeting_done_fit"), ...move("meeting-no-show", "Did not show up", "meeting_no_show"), book("New time", "job"));
    case "qualified":
      return pick(offer, reach, demo);
    case "offer_sent":
      return pick(reach, ...accept, offer, demo);
    case "demo_booked":
      if (f.demoWorkId) return pick({ key: "work", label: "Open the demo", kind: "work" }, reach, offer, ...accept);
      return pick(demoDone[0], reach, book("New time", "single_machine_demo"), offer, ...accept);
    case "demo_done":
      return pick(reach, ...accept, offer);
    case "lost":
      return { main: move("reopen", "Reopen", "lead_reopened")[0], quiet: f.hasPhone ? [CALL] : [], more: [] };
    case "ordered":
    case "won":
      return { main: null, quiet: [], more: [] };
    // A stage the tenant added: no rules of its own, but the lead is still open.
    default:
      return pick(reach, SCHEDULE);
  }
}

/**
 * What a new booking of this kind does to the open visits. It takes the place of `old`: where the stage waits for a visit,
 * whenever that was; elsewhere only one still ahead, since one whose time passed may have taken place. `keep` = the others
 * still ahead: the booking names them, so the server can refuse when there is one the person did not see.
 */
export function openVisits(stage: string, kind: BookingKind, f: Pick<DealFacts, "visits" | "demos">, now: number): { old: Visit | null; keep: number[] } {
  const all = isSiteVisit(kind) ? f.visits : f.demos;
  const waits = stage === "demo_booked" || stage === "discovery_booked";
  const old = all[0] && (waits || all[0].at > now) ? all[0] : null;
  return { old, keep: all.filter((v) => v !== old && v.at > now).map((v) => v.id) };
}

/** The visit that was held when someone says so: the latest one that starts today (Budapest) or earlier. */
export const heldVisit = <V extends Visit>(visits: V[], now: number): V | null =>
  visits.filter((v) => budapestDay(new Date(v.at)) <= budapestDay(new Date(now))).sort((a, b) => b.at - a.at)[0] ?? null;

/** The kinds the drawer offers. A call that books on an offer that is out moves the lead to the demo, so no site visit there. */
export const bookingKinds = (b: { event?: string }, calling: boolean) => BOOKING_KINDS.filter((k) => !(calling && b.event === "demo_booked" && isSiteVisit(k)));

/** The stage step a booking carries. After a call every kind does; from a button a demo for a demo, a site visit for a site visit. */
export const bookingEvent = (b: { kind: BookingKind; event?: string }, kind: BookingKind, calling: boolean) =>
  calling || isSiteVisit(kind) === isSiteVisit(b.kind) ? b.event : undefined;

/** What "Wants a time" on a call books in this stage: a demo once an offer is out, else the first visit. */
export function bookingFor(stage: string): { kind: BookingKind; event?: string; to?: string } {
  const event = stage === "offer_sent" ? "demo_booked" : "call_meeting_booked";
  const t = findTransition(DEFAULT_TRANSITIONS, stage, event);
  const kind: BookingKind = ["qualified", "offer_sent", "demo_booked"].includes(stage) ? "single_machine_demo" : "job";
  return t ? { kind, event, to: t.to } : { kind };
}

/** Quick answers to "until when": a working day, weeks or months away. */
export function pauseChoices(now: Date): { label: string; day: string }[] {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(now).split("-").map(Number);
  const workday = (at: Date) => { while ([0, 6].includes(at.getUTCDay())) at.setUTCDate(at.getUTCDate() + 1); return at.toISOString().slice(0, 10); };
  // The 31st of a shorter month is its last day, not the 3rd of the next one.
  const months = (n: number) => new Date(Date.UTC(y, m - 1 + n, Math.min(d, new Date(Date.UTC(y, m + n, 0)).getUTCDate())));
  return [
    { label: "2 weeks", day: workday(new Date(Date.UTC(y, m - 1, d + 14))) },
    { label: "1 month", day: workday(months(1)) }, { label: "3 months", day: workday(months(3)) }, { label: "6 months", day: workday(months(6)) },
  ];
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
  if (hour < 14 && ![0, 6].includes(today.weekday)) list.push({ label: "Today 15:00", day: today.day, time: "15:00" });
  const next = ahead(1);
  const tomorrow = wall(new Date(now.getTime() + 86_400_000)).day === next;
  list.push({ label: tomorrow ? "Tomorrow 9:00" : "Monday 9:00", day: next, time: "09:00" });
  list.push({ label: "In a week", day: ahead(7), time: "09:00" }, { label: "In a month", day: ahead(30), time: "09:00" });
  return list;
}
