const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", ...o });
const DAY = part({ day: "numeric", month: "short" }), FULL = part({ day: "numeric", month: "short", year: "numeric" }), YEAR = part({ year: "numeric" });

/** PURE: "26 Dec" in a list, "26 Dec 2025" when it is another year. */
export const shortDate = (d: Date, now: Date): string => (YEAR.format(d) === YEAR.format(now) ? DAY : FULL).format(d);
