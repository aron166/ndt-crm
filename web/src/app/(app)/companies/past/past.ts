// Pure rules of the Régi ügyfelek list. No DB import.
import { firstPhone } from "@/lib/phone";
import { isSuppressed, type SuppressionSet } from "@/lib/suppression/match";
import { fullName } from "@/lib/utils";

/** They bought different things, so they are called with a different offer. PROPOSAL copy. */
export const PAST_GROUPS = [
  { key: "builders", label: "Építőipar és tervezés" },
  { key: "industry", label: "Ipar" },
  { key: "other", label: "Egyéb" },
] as const;
export type PastGroup = (typeof PAST_GROUPS)[number]["key"];

/** Construction (F, one import wrote the word out) or engineering design (TEÁOR 71), then manufacturing (C). */
export function pastGroup(industryCode: string | null, teaorCode: string | null): PastGroup {
  const code = industryCode?.trim() ?? "";
  if (code === "F" || /^építő/i.test(code) || teaorCode?.trim().startsWith("71")) return "builders";
  return code === "C" ? "industry" : "other";
}

export interface PastContact {
  id: number; phone: string | null; email: string | null; isPrimary: boolean; endedAt: Date | null;
  person: { firstName: string; lastName: string; phone: string | null; email: string | null; deletedAt: Date | null };
}
export interface PastCompany {
  id: number; name: string; city: string | null; website: string | null;
  industryCode: string | null; teaorCode: string | null; contacts: PastContact[];
}
export interface InvoiceStat { count: number; lastYear: number | null }
export interface PastRow {
  id: number; name: string; city: string | null; contact: string | null; phone: string | null;
  invoices: number; lastYear: number | null; group: PastGroup;
}

/**
 * Real jobs per company. A credit note is not a job, and it cancels one invoice of the same amount (the latest
 * one not after it), so a company whose only invoice was cancelled never bought. A partial credit cancels nothing.
 */
export function invoiceStats(rows: { companyId: number; net: number | null; year: number | null }[]): Map<number, InvoiceStat> {
  const jobs = new Map<number, { net: number | null; year: number | null }[]>();
  for (const r of rows) if (r.net == null || r.net >= 0) jobs.set(r.companyId, [...(jobs.get(r.companyId) ?? []), r]);
  for (const list of jobs.values()) list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  for (const c of rows) {
    if (c.net == null || c.net >= 0) continue;
    const list = jobs.get(c.companyId);
    const i = list?.findIndex((j) => j.net === -c.net! && (c.year == null || j.year == null || j.year <= c.year)) ?? -1;
    if (i >= 0) list!.splice(i, 1);
  }
  const out = new Map<number, InvoiceStat>();
  for (const [id, list] of jobs) if (list.length > 0) out.set(id, { count: list.length, lastYear: list.find((j) => j.year != null)?.year ?? null });
  return out;
}

/** "https://www.ceg.hu/x" as an address on that domain, so the one suppression rule judges it. */
function siteAddress(website: string | null): string | null {
  const host = website?.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#:]/)[0];
  return host ? `x@${host}` : null;
}

/**
 * Companies we have invoiced, the most recent year first, then the most invoices. Left out: a company whose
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
      invoices: stat.count, lastYear: stat.lastYear, group: pastGroup(c.industryCode, c.teaorCode),
    });
  }
  return rows.sort((a, b) =>
    (b.lastYear ?? 0) - (a.lastYear ?? 0)
    || b.invoices - a.invoices
    || Number(!!b.phone) - Number(!!a.phone)
    || a.name.localeCompare(b.name, "hu"));
}
