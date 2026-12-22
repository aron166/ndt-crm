// Pure rules of the Régi ügyfelek list. No DB import.
import { firstPhone } from "@/lib/phone";
import { isSuppressed, type SuppressionSet } from "@/lib/suppression/match";
import { fullName } from "@/lib/utils";

/** From this many invoices a company counts as a returning customer. */
export const REPEAT_MIN = 5;

export interface PastContact {
  id: number; phone: string | null; email: string | null; isPrimary: boolean; endedAt: Date | null;
  person: { firstName: string; lastName: string; phone: string | null; email: string | null; deletedAt: Date | null };
}
export interface PastCompany {
  id: number; name: string; city: string | null; website: string | null; contacts: PastContact[];
}
export interface InvoiceStat { count: number; lastYear: number | null }
export interface PastRow {
  id: number; name: string; city: string | null; contact: string | null; phone: string | null;
  invoices: number; lastYear: number | null; repeat: boolean;
}

/** "https://www.ceg.hu/x" as an address on that domain, so the one suppression rule judges it. */
function siteAddress(website: string | null): string | null {
  const host = website?.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#:]/)[0];
  return host ? `x@${host}` : null;
}

/**
 * Companies we have invoiced, returning ones first, then the most recent year. Left out: a company whose
 * domain asked not to be contacted, and one where every reachable contact asked the same. A suppressed
 * contact is never the one shown.
 */
export function pastCustomers(companies: PastCompany[], stats: Map<number, InvoiceStat>, suppressed: SuppressionSet, now: Date): PastRow[] {
  const domains: SuppressionSet = { emails: new Set(), domains: suppressed.domains };
  const rows: PastRow[] = [];
  for (const c of companies) {
    const stat = stats.get(c.id);
    if (!stat || stat.count === 0) continue;
    const addresses = [siteAddress(c.website), ...c.contacts.flatMap((x) => [x.email, x.person.email])];
    if (addresses.some((a) => isSuppressed(a, domains))) continue;

    const current = c.contacts.filter((x) => (!x.endedAt || x.endedAt > now) && !x.person.deletedAt);
    const allowed = current.filter((x) => !isSuppressed(x.email, suppressed) && !isSuppressed(x.person.email, suppressed));
    if (current.length > 0 && allowed.length === 0) continue;

    const best = allowed
      .map((x) => ({ x, phone: firstPhone(x.phone, x.person.phone) }))
      .sort((a, b) => Number(!!b.phone) - Number(!!a.phone) || Number(b.x.isPrimary) - Number(a.x.isPrimary) || a.x.id - b.x.id)[0];
    const name = best ? fullName(best.x.person.firstName, best.x.person.lastName) : "-";
    rows.push({
      id: c.id, name: c.name, city: c.city, contact: name === "-" ? null : name, phone: best?.phone ?? null,
      invoices: stat.count, lastYear: stat.lastYear, repeat: stat.count >= REPEAT_MIN,
    });
  }
  return rows.sort((a, b) =>
    Number(b.repeat) - Number(a.repeat)
    || (b.lastYear ?? 0) - (a.lastYear ?? 0)
    || Number(!!b.phone) - Number(!!a.phone) // same year: someone you can ring comes first
    || b.invoices - a.invoices
    || a.name.localeCompare(b.name, "hu"));
}
