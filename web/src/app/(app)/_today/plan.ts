// PURE: where the coming days stand, so that neither column of the dashboard ends half way down.

/** "week": under the list, a column a day, down to the end of the sheet. "beside": in the side column, a line a day. */
export type Plan = "week" | "beside";

export interface Parts { /** The rows shown in each group of the list. */ groups: number[]; checks: number; /** Offers and events: what stands in the side column besides. */ side: number }

/** Heights in px: a head with its padding, a row, a reply. The list may take this much when a week goes under it in a window of 900. */
const HEAD = 52, ROW = 40, CHECK = 72, ROOM = 350;

export function planOf({ groups, checks, side }: Parts): Plan {
  const part = (n: number, row: number) => (n > 0 ? HEAD + n * row : 0);
  const list = groups.reduce((h, n) => h + part(n, ROW), 0) + part(checks, CHECK);
  return side > 0 && list <= ROOM ? "week" : "beside";
}
