// Calendar days in Budapest, safe to import from client components.

// One for all calls: making a formatter costs far more than using it, and every list asks for the day of every row.
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" });

/** Calendar day in Budapest as a day number (never the server timezone). */
export function budapestDay(d: Date): number {
  const [y, m, day] = ymd.format(d).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, day) / 86_400_000);
}

/** A day picked without an hour is stored as UTC midnight (1 or 2 am in Budapest, when nobody books a call). */
export function isDayOnly(due: Date): boolean {
  return due.getTime() % 86_400_000 === 0;
}

/** A day without an hour, the way a picked one is stored: only the day of `d` in Budapest is left of it. */
export const wholeDay = (d: Date): Date => new Date(budapestDay(d) * 86_400_000);
