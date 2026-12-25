// Time-to-first-contact and the tier-A "call within 1 hour" flag. Pure: no db.

/** interaction.type values that count as contact with the lead ("note" does not). */
export const FIRST_CONTACT_TYPES = ["call", "email", "meeting", "site_visit", "field_visit"];

export const TIER_A_CALL_WINDOW_MIN = 60;

type LeadKey = { id: number; companyId: number | null; personId: number | null; createdAt: Date };
type ContactRow = { leadId: number | null; companyId: number | null; personId: number | null; occurredAt: Date };

/** Earliest contact on/after lead creation tied to the lead, its company or its person. */
export function firstContactFor(lead: LeadKey, rows: ContactRow[]): Date | null {
  let min: Date | null = null;
  for (const r of rows) {
    const match =
      r.leadId === lead.id ||
      (r.companyId != null && r.companyId === lead.companyId) ||
      (r.personId != null && r.personId === lead.personId);
    if (match && r.occurredAt >= lead.createdAt && (!min || r.occurredAt < min)) min = r.occurredAt;
  }
  return min;
}

export function minutesToFirstContact(leadCreatedAt: Date, firstContactAt: Date | null): number | null {
  if (!firstContactAt) return null;
  return Math.max(0, Math.floor((firstContactAt.getTime() - leadCreatedAt.getTime()) / 60000));
}

export function tierAFlag(
  tier: string | null,
  createdAt: Date,
  firstContactAt: Date | null,
  now: Date,
): "due" | "overdue" | null {
  if (tier !== "A" || firstContactAt) return null;
  return (now.getTime() - createdAt.getTime()) / 60000 > TIER_A_CALL_WINDOW_MIN ? "overdue" : "due";
}

/** For the screen: 42 -> "42 min", 185 -> "3 h 5 min", 2 days 4 h -> "2 d 4 h". */
export const formatMinutesEn = (m: number): string =>
  formatMinutes(m).replace(/ p\b/, " min").replace(/ ó(?= |$)/, " h").replace(/ n(?= |$)/, " d");

/** For the weekly mail. 42 -> "42 p", 185 -> "3 ó 5 p", 2 days 4 h -> "2 n 4 ó". Two largest units, zeros dropped. */
export function formatMinutes(m: number): string {
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  const parts: [number, string][] = d > 0 ? [[d, "n"], [h, "ó"]] : h > 0 ? [[h, "ó"], [min, "p"]] : [[min, "p"]];
  return parts.filter(([n], i) => n > 0 || i === 0).map(([n, u]) => `${n} ${u}`).join(" ");
}
