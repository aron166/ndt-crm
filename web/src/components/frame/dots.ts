export const MOST_DOTS = 8;

/** PURE: how a count is drawn over a day: one dot each, and from nine on a few dots under the number. */
export function dotsOf(count: number): { dots: number; number: number | null } {
  return count > MOST_DOTS ? { dots: 4, number: count } : { dots: Math.max(0, count), number: null };
}
