/** PURE: one page of a list that is read in parts, one after the other (what is open, then what is over): what to read of each. A page past the end is the last one. */
export function pageParts(page: number, size: number, counts: number[]): { page: number; total: number; parts: { skip: number; take: number }[] } {
  const total = counts.reduce((n, c) => n + c, 0), at = Math.min(page, Math.max(1, Math.ceil(total / size)));
  let start = (at - 1) * size, left = size;
  const parts = counts.map((count) => {
    const skip = Math.min(start, count), take = Math.min(left, count - skip);
    start -= skip; left -= take;
    return { skip, take };
  });
  return { page: at, total, parts };
}
