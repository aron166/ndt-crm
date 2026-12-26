// PURE: the last few things that happened with customers.
import { en } from "@/lib/en";
import type { WaitingOffer } from "@/lib/dashboard/queries";
import type { WorkRow } from "@/lib/work/read";
import type { LeadRow } from "../leads/table/rows";
import { budapestDay } from "@/lib/day";

export interface LatelyEvent { key: string; word: string; name: string; amount: number | null; href: string; days: number }

const SHOWN = 5, WITHIN = 30;

export function latelyOf(leads: Pick<LeadRow, "id" | "name" | "created">[], jobs: WorkRow[], offers: WaitingOffer[], now: Date): LatelyEvent[] {
  const ago = (d: Date) => budapestDay(now) - budapestDay(d);
  return [
    ...jobs.flatMap((w): LatelyEvent[] => {
      const base = { name: w.customer, amount: w.net || null, href: `/work/${w.id}` };
      return [
        ...(w.place === "paid" && w.endedAt ? [{ ...base, key: `p${w.id}`, word: "Paid", days: ago(w.endedAt) }] : []),
        ...(w.place !== "cancelled" ? [{ ...base, key: `a${w.id}`, word: "Accepted", days: ago(w.acceptedAt) }] : []),
      ];
    }),
    ...offers.map((o) => ({ key: `o${o.id}`, word: "Offer", name: o.name, amount: o.net, href: o.href, days: o.days })),
    ...leads.map((l) => ({ key: `l${l.id}`, word: "Enquiry", name: en(l.name), amount: null, href: `/leads/${l.id}`, days: ago(l.created) })),
  ].filter((e) => e.days >= 0 && e.days <= WITHIN).sort((a, b) => a.days - b.days).slice(0, SHOWN); // stable: money first within a day
}

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short" });
/** "today", "yesterday", "24 Dec". */
export const agoText = (days: number, now: Date) => (days === 0 ? "today" : days === 1 ? "yesterday" : date.format(new Date(now.getTime() - days * 86_400_000)));
