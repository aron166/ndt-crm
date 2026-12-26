import { moneyShort } from "@/lib/money";

// PURE: what a group of jobs comes to, net. A job from before may have no price: the sum then says so, because it is not the whole one.

export interface JobSum { count: number; net: number; /** How many of them have no price. */ unpriced: number }

export const sumOf = (rows: { net: number | null }[]): JobSum => ({ count: rows.length, net: rows.reduce((n, w) => n + (w.net ?? 0), 0), unpriced: rows.filter((w) => w.net == null).length });
export const noPrice = (s: JobSum): boolean => s.count > 0 && s.unpriced === s.count;
/** The large figure, without its "Ft". */
export const sumText = (s: JobSum): string => (noPrice(s) ? "No price" : moneyShort(s.net).replace(" Ft", ""));
/** What the figure leaves out. */
export const unpricedText = (s: JobSum): string | null => (s.unpriced > 0 && !noPrice(s) ? `${s.unpriced} without a price` : null);
