// Calendar days in Budapest, safe to import from client components.

/** Calendar day in Budapest as a day number (never the server timezone). */
export function budapestDay(d: Date): number {
  const [y, m, day] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(d).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, day) / 86_400_000);
}

/** A day picked without an hour is stored as UTC midnight (1 or 2 am in Budapest, when nobody books a call). */
export function isDayOnly(due: Date): boolean {
  return due.getTime() % 86_400_000 === 0;
}
