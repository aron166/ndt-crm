const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" });
/** "14:30" in Budapest. */
export const hourOf = (d: Date) => hour.format(d);
