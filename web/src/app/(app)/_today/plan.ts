// PURE: which part stands under the list of what is due, so that the two columns of the dashboard end near each other.

/** "beside": the days, the offers and the events all stand in the side column. "offers" and "days": that part stands under the list. */
export type Plan = "beside" | "offers" | "days";

export interface Parts { /** The rows shown in each group of the list. */ groups: number[]; checks: number; offers: number; events: number }

/** Heights in px on a wide screen: a head with its padding, and the rows. */
const HEAD = 52, ROW = 40, SIDE_ROW = 28, DAYS = HEAD + 7 * SIDE_ROW, CHECK = 72, QUIET = 44;
/** So uneven may the columns be before something moves. */
const ENOUGH = 120;
const part = (n: number, row: number) => (n > 0 ? HEAD + n * row : 0);

export function planOf({ groups, checks, offers, events }: Parts): Plan {
  const main = (groups.reduce((h, n) => h + part(n, ROW), 0) + part(checks, CHECK)) || QUIET;
  const beside = part(offers, SIDE_ROW), side = DAYS + beside + part(events, SIDE_ROW);
  const gap = main - side;
  if (gap >= -ENOUGH) return "beside";
  const offersMoved = offers > 0 ? Math.abs(gap + part(offers, ROW) + beside) : Infinity;
  return offersMoved <= Math.abs(gap + 2 * DAYS) ? "offers" : "days";
}
