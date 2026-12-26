// PURE: the money of the jobs by month, and what is still to come in. A job counts at the same place as on /work.
import { budapestDay } from "@/lib/day";
import { moneyShort } from "@/lib/money";
import type { Place } from "@/lib/work/work";

export interface MoneyJob { id: number; place: Place; net: number | null; invoicedAt: Date | null; paymentDue: Date | null; paidAt: Date | null }
/** `unpriced`: jobs in it nobody put a price on, so the sum is short of them. */
export interface Figure { sum: number; count: number; unpriced: number; href: string }
export interface Month { key: string; label: string; name: string; now: boolean; paid: number; overdue: number; coming: number }
export interface Money {
  months: Month[];
  /** Every unpaid invoice; the late ones are in it. */
  toCollect: Figure;
  overdue: Figure;
  /** Done, and no invoice yet. */
  toInvoice: Figure;
  /** Unpaid and in no column: nobody wrote down a date, or it is due after the last month. */
  undated: number;
  later: number;
}

/** At most five months back and one ahead; at least four in all. */
const BEFORE = 5, AFTER = 1, FEWEST = 4;
const ym = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit" });
const long = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long" });
const monthOf = (d: Date) => ym.format(d).slice(0, 7);

/** The jobs concerned: the one itself, or the stage of the list on /work where all of them stand. An unpaid bill stands under "To collect" there, whatever the work still needs (stageOf). */
const hrefOf = (jobs: MoneyJob[], stage: "invoiced" | "done"): string => (jobs.length === 1 ? `/work/${jobs[0].id}` : jobs.length > 1 ? `/work?place=${stage}` : "/work");
const figure = (jobs: MoneyJob[], stage: "invoiced" | "done"): Figure =>
  ({ sum: jobs.reduce((n, j) => n + (j.net ?? 0), 0), count: jobs.length, unpriced: jobs.filter((j) => j.net == null).length, href: hrefOf(jobs, stage) });

export function moneyOf(jobs: MoneyJob[], now: Date): Money {
  const [y, m] = monthOf(now).split("-").map(Number);
  const months = Array.from({ length: BEFORE + 1 + AFTER }, (_, i): Month => {
    const first = new Date(Date.UTC(y, m - 1 - BEFORE + i, 1));
    return { key: first.toISOString().slice(0, 7), label: long.format(first).slice(0, 3), name: long.format(first), now: i === BEFORE, paid: 0, overdue: 0, coming: 0 };
  });
  const at = new Map(months.map((x) => [x.key, x]));
  const live = jobs.filter((j) => j.place !== "cancelled");
  for (const j of live) if (j.paidAt) { const x = at.get(monthOf(j.paidAt)); if (x) x.paid += j.net ?? 0; }

  const unpaid = live.filter((j) => j.invoicedAt && !j.paidAt && j.net !== 0);
  const isOverdue = (j: MoneyJob) => j.paymentDue != null && budapestDay(j.paymentDue) < budapestDay(now);
  let undated = 0, later = 0;
  for (const j of unpaid) {
    const net = j.net ?? 0;
    if (!j.paymentDue) undated += net;
    else if (isOverdue(j)) months[BEFORE].overdue += net;
    else { const x = at.get(monthOf(j.paymentDue)); if (x) x.coming += net; else later += net; }
  }
  // Months before the first money say nothing.
  const first = months.findIndex((x) => x.paid + x.overdue + x.coming > 0), start = Math.min(first < 0 ? months.length : first, months.length - FEWEST);
  return {
    months: months.slice(start), undated, later, toCollect: figure(unpaid, "invoiced"), overdue: figure(unpaid.filter(isOverdue), "invoiced"),
    toInvoice: figure(live.filter((j) => j.place === "done" && j.net !== 0), "done"),
  };
}

/** The numbers of a month by their kind, in the order they stack. */
export const SERIES = [["paid", "Paid"], ["overdue", "Overdue"], ["coming", "Coming"]] as const;
/** Without "Ft": the title says what it counts. */
export const short = (n: number) => moneyShort(n).replace(/ Ft$/, "");

/** One month with money makes no chart, only a line: "December: 5.1M paid, 720k overdue". Null: there are more. */
export function inWords({ months }: Pick<Money, "months">): string | null {
  const filled = months.filter((x) => SERIES.some(([k]) => x[k] > 0));
  if (filled.length > 1) return null;
  const x = filled[0];
  return x ? `${x.name}: ${SERIES.filter(([k]) => x[k] > 0).map(([k, label]) => `${short(x[k])} ${label.toLowerCase()}`).join(", ")}` : "Nothing paid yet";
}

const ROUND = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
/** Zero, a round number, and twice that: the smallest pair the highest column fits under. */
export function axisOf(max: number): number[] {
  if (max <= 0) return [0];
  const unit = 10 ** Math.floor(Math.log10(max / 2));
  const step = ROUND.find((r) => r * unit * 2 >= max)! * unit;
  return [0, step, step * 2];
}
