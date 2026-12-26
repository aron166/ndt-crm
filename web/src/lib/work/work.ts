// A job (V2 step 3): what was agreed, how far it is and what has to happen next. It starts when a person confirms the yes to an
// offer, and ends when it is done and paid. PURE, no database. Nobody moves a job by hand: where it stands follows from its dates.
import { budapestDay, isDayOnly, wholeDay } from "@/lib/day";
import { dueLabel } from "@/lib/due";
import type { OfferTemplate } from "@/lib/offers/offer";

export const WORK_KINDS = ["demo", "service", "rental", "purchase"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export const WORK_KIND_LABEL: Record<WorkKind, string> = { demo: "Demo", service: "Survey", rental: "Rental", purchase: "Machine sale" };
/** What the job is, in a few words: its name, and its kind when the name does not say it. */
export const whatIs = (title: string, kind: WorkKind) =>
  title.toLowerCase().includes(WORK_KIND_LABEL[kind].toLowerCase()) ? title : `${title}, ${WORK_KIND_LABEL[kind]}`;
/** For the morning message, which is Hungarian. */
export const WORK_KIND_HU: Record<WorkKind, string> = { demo: "demó", service: "felmérés", rental: "bérlés", purchase: "gépeladás" }; // PROPOSAL copy
export const WORK_KIND_BY_TEMPLATE: Record<OfferTemplate, WorkKind> = { demo: "demo", big_service: "service", rental: "rental", purchase: "purchase" };

/** How the yes came. A machine may tell us about it, only a person can confirm it. */
export const ACCEPTED_VIA = ["call", "email", "signed", "in_person"] as const;
export type AcceptedVia = (typeof ACCEPTED_VIA)[number];
export const ACCEPTED_VIA_LABEL: Record<AcceptedVia | "before", string> = {
  call: "On the phone", email: "By email", signed: "Signed paper", in_person: "In person", before: "Before jobs had their own record",
};
export const PROOF_MIN = 3;
export const PROOF_MAX = 1000;

export interface WorkFacts {
  kind: WorkKind;
  /** 0 = free; null = not known (from before). */
  net: number | null;
  nextDue: Date | null;
  startedAt: Date | null;
  doneAt: Date | null;
  cancelledAt: Date | null;
  invoicedAt: Date | null;
  paymentDue: Date | null;
  paidAt: Date | null;
  /** The open visit, when a time is booked. */
  visitAt: Date | null;
}

/** The one line of a job: agreed, booked, done, invoiced, paid. */
export const PLACES = ["todo", "booked", "done", "invoiced", "paid"] as const;
export type Place = (typeof PLACES)[number] | "cancelled";
export const PLACE_LABEL: Record<Place, string> = { todo: "To do", booked: "Booked", done: "Done", invoiced: "Invoiced", paid: "Paid", cancelled: "Cancelled" };

export const isFree = (w: Pick<WorkFacts, "net">) => w.net === 0;
/** Nothing more is expected from us or from them. */
export const isFinished = (w: Pick<WorkFacts, "net" | "doneAt" | "paidAt" | "cancelledAt">) => w.cancelledAt != null || (w.doneAt != null && (w.paidAt != null || isFree(w)));

export function placeOf(w: WorkFacts): Place {
  if (w.cancelledAt) return "cancelled";
  if (w.doneAt) return w.paidAt ? "paid" : w.invoicedAt ? "invoiced" : "done";
  return w.startedAt || w.visitAt ? "booked" : "todo";
}

/** How a job stands, in the words other programs read (digest-jobs.ts). The money is told only when it says more than the place does. */
export function placeName(w: WorkFacts): string {
  const place = placeOf(w);
  if (place === "booked" && w.startedAt) return w.kind === "rental" ? "Out with the customer" : "In progress";
  if (place === "done" && isFree(w)) return "Done, free";
  const early = !w.doneAt && (w.paidAt ? ", already paid" : w.invoicedAt ? ", already invoiced" : "");
  return PLACE_LABEL[place] + (early || "");
}

/** What is said beside the name of a job on screen: once it is done, what has to happen with its money. */
export function placeLabel(w: WorkFacts): string {
  const place = placeOf(w);
  return place === "invoiced" ? "To collect" : place === "done" && !isFree(w) ? "To invoice" : placeName(w);
}

/** To collect: a bill counts from the day it goes out until it is paid, also while the work is still to be done. */
export const isOwed = (w: Pick<WorkFacts, "net" | "invoicedAt" | "paidAt">): boolean => w.invoicedAt != null && w.paidAt == null && w.net !== 0;
export const isOverdue = (w: Pick<WorkFacts, "net" | "invoicedAt" | "paidAt" | "paymentDue">, now: Date): boolean =>
  isOwed(w) && w.paymentDue != null && budapestDay(w.paymentDue) < budapestDay(now);

/** The day of the work itself: a booked visit at its hour, whatever was planned before it was booked, else a whole day. */
export const ownDue = (w: WorkFacts): Date | null => (isFinished(w) ? null : !w.doneAt && !w.startedAt && w.visitAt ? w.visitAt : w.nextDue && wholeDay(w.nextDue));
/** The payment day of a late bill, when the work itself waits for a later one. */
function lateBill(w: WorkFacts, now: Date): Date | null {
  if (isFinished(w) || !isOverdue(w, now)) return null;
  const pay = wholeDay(w.paymentDue!), own = ownDue(w);
  return own && own <= pay ? null : pay;
}

/** When somebody has to do something: the day of the work, or that of a bill that is late already. */
export const dueOf = (w: WorkFacts, now: Date = new Date()): Date | null => lateBill(w, now) ?? ownDue(w);

/** The day after a step that names none: the payment day of an invoice, what stood before, else the next workday. */
export function dueAfter(w: WorkFacts, nextWorkday: Date): Date | null {
  if (isFinished(w)) return null;
  if (w.doneAt) return (w.invoicedAt ? w.paymentDue : null) ?? nextWorkday;
  return w.nextDue ?? nextWorkday;
}

export type WorkMoveKey = "book" | "start" | "done" | "sign" | "invoice" | "paid" | "date" | "note" | "undo" | "cancel";
export interface WorkMove { key: WorkMoveKey; label: string }
export interface WorkMoves { main: WorkMove | null; quiet: WorkMove[]; more: WorkMove[] }

const DONE: Record<WorkKind, string> = { demo: "Demo held", service: "Done without a signature", rental: "Equipment returned", purchase: "Machine delivered" };
const INVOICE: WorkMove = { key: "invoice", label: "Invoice sent" };
/** What is done, not how it stands: "Paid" is also the last stage. */
const PAID: WorkMove = { key: "paid", label: "Mark paid" };

/** The last thing that was marked, so one wrong tap can be taken back. Null: nothing to take back. */
export function lastStep(w: WorkFacts): "cancelled" | "paid" | "invoiced" | "done" | "started" | null {
  if (w.cancelledAt) return w.kind === "demo" ? null : "cancelled";
  const marked = ([["paid", w.paidAt], ["invoiced", w.invoicedAt], ["done", w.doneAt], ["started", w.startedAt]] as const).filter((x): x is [typeof x[0], Date] => x[1] != null);
  // Money is always the later step of two marked in the same moment, so only the time decides, and the order above on a tie.
  const last = marked.reduce<(typeof marked)[number] | null>((last, x) => (last && last[1] >= x[1] ? last : x), null)?.[0] ?? null;
  // The end of a demo moved the sale on, and other steps followed from it there.
  return w.kind === "demo" && last === "done" ? null : last;
}

/** What to do now: one main button, at most two quiet ones, the rest in the menu. */
export function workMoves(w: WorkFacts): WorkMoves {
  const more: WorkMove[] = [];
  const undo: WorkMove[] = lastStep(w) ? [{ key: "undo", label: "Undo the last step" }] : [];
  if (isFinished(w)) return { main: null, quiet: [], more: undo };
  if (w.doneAt) return { main: w.invoicedAt ? PAID : INVOICE, quiet: [], more: [{ key: "date", label: "Change the date" }, ...undo] };

  const booked = w.visitAt != null;
  const book: WorkMove = { key: "book", label: booked ? "New time" : "Book a time" };
  const done: WorkMove = { key: "done", label: DONE[w.kind] };
  const sign: WorkMove = { key: "sign", label: "Done, get signature" };
  let main: WorkMove, quiet: WorkMove[] = [];
  switch (w.kind) {
    case "service":
      [main, quiet] = booked ? [sign, [book]] : [book, [sign]];
      more.push(done);
      break;
    case "demo":
      [main, quiet] = booked ? [done, [book]] : [book, [done]];
      break;
    case "rental":
      [main, quiet] = w.startedAt ? [done, []] : [{ key: "start", label: "Equipment handed over" }, [book]];
      break;
    case "purchase":
      [main, quiet] = [done, [book]];
      break;
  }
  if (!booked || w.startedAt) more.push({ key: "date", label: "Change the date" });
  if (!isFree(w) && !w.paidAt) more.push(w.invoicedAt ? PAID : INVOICE);
  more.push(...undo);
  if (!w.invoicedAt && !w.paidAt) more.push({ key: "cancel", label: "Cancel the job" });
  return { main, quiet, more: more.filter((m) => m.key !== main.key && !quiet.some((q) => q.key === m.key)) };
}

const CHECK_PAYMENT = "Check the payment";
/** The step of the work itself, whatever bill is late. */
export function ownStep(w: WorkFacts): string | null {
  if (isFinished(w)) return null;
  if (w.doneAt) return w.invoicedAt ? CHECK_PAYMENT : "Send the invoice";
  if (w.kind === "rental" && w.startedAt) return "The equipment comes back";
  if (w.visitAt) return w.kind === "demo" ? "Demo" : w.kind === "service" ? "On site" : w.kind === "rental" ? "Handover" : "Delivery";
  return w.kind === "rental" ? "Hand over the equipment" : w.kind === "purchase" ? "Deliver the machine" : "Book a time";
}

/** The next step in words, for the lists. Behind a late bill the work is still said when it has an hour or is due by today, so a booked visit never drops out. */
export function stepOf(w: WorkFacts, now: Date = new Date()): string | null {
  const step = ownStep(w), own = ownDue(w);
  if (!step || !lateBill(w, now)) return step;
  const both = own && step !== CHECK_PAYMENT && (!isDayOnly(own) || budapestDay(own) <= budapestDay(now));
  return both ? `${CHECK_PAYMENT}, ${step.charAt(0).toLowerCase()}${step.slice(1)} ${dueLabel(own, now).text}` : CHECK_PAYMENT;
}

/** Did the visit take place already, as far as the calendar knows? Only its own day or an earlier one can be marked as held. */
export const visitIsDue = (at: Date, now: Date) => budapestDay(at) <= budapestDay(now);

/** What is written in the history of a job. */
export const EVENT_LABEL: Record<string, string> = {
  accepted: "Offer accepted", carried_over: "Moved here from the sale", booked: "Time booked", started: "Equipment handed over", done: "Done", signed: "Done and signed",
  invoiced: "Invoice sent", paid: "Paid", cancelled: "Cancelled", undone: "Taken back", date: "Date changed", note: "Note", owner: "Owner changed", paper: "Paper added",
};
