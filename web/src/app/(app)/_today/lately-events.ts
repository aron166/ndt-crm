// PURE: the last few things that happened with customers.
import { en } from "@/lib/en";
import type { WaitingOffer } from "@/lib/quotes/waiting";
import type { WorkRow } from "@/lib/work/read";
import { budapestDay } from "@/lib/day";

export interface LatelyEvent { key: string; word: string; name: string; amount: number | null; href: string; days: number }

/** So many are told. */
const SHOWN = 5;
/** So many new enquiries are read for it: some fold into the line of an offer or a job. */
export const LATELY = 8;
/** What came later in a sale, first. */
const LATEST = ["Paid", "Accepted", "Offer", "Enquiry"];
/** Days. */
export const WITHIN = 30;

/** Where an offer is answered: on its opportunity, else on its own page. */
export const offerHref = (o: Pick<WaitingOffer, "id" | "leadId">) => (o.leadId != null ? `/leads/${o.leadId}` : `/quotes/${o.id}`);

export function latelyOf(leads: { id: number; name: string; created: Date }[], jobs: WorkRow[], offers: WaitingOffer[], now: Date): LatelyEvent[] {
  const ago = (d: Date) => budapestDay(now) - budapestDay(d);
  const events = [
    ...jobs.flatMap((w): LatelyEvent[] => {
      const base = { name: w.customer, amount: w.net || null, href: `/work/${w.id}` };
      return [
        ...(w.place === "paid" && w.endedAt ? [{ ...base, key: `p${w.id}`, word: "Paid", days: ago(w.endedAt) }] : []),
        ...(w.place !== "cancelled" ? [{ ...base, key: `a${w.id}`, word: "Accepted", days: ago(w.acceptedAt) }] : []),
      ];
    }),
    ...offers.map((o) => ({ key: `o${o.id}`, word: "Offer", name: o.name, amount: o.sum, href: offerHref(o), days: o.days })),
    ...leads.map((l) => ({ key: `l${l.id}`, word: "Enquiry", name: en(l.name), amount: null, href: `/leads/${l.id}`, days: ago(l.created) })),
  ].filter((e) => e.days >= 0 && e.days <= WITHIN).sort((a, b) => a.days - b.days || LATEST.indexOf(a.word) - LATEST.indexOf(b.word));
  // One line for a customer and a day: the last thing that happened then.
  const seen = new Set<string>();
  return events.filter((e) => { const once = `${e.days} ${e.name}`; return !seen.has(once) && seen.add(once); }).slice(0, SHOWN);
}

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short" });
/** "today", "yesterday", "24 Dec". */
export const agoText = (days: number, now: Date) => (days === 0 ? "today" : days === 1 ? "yesterday" : date.format(new Date(now.getTime() - days * 86_400_000)));
