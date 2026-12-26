// Pure rules of the Régi ügyfelek list. No DB import.
import { budapestDay } from "@/lib/day";
import { firstPhone } from "@/lib/phone";
import { isSuppressed, splitAddresses, type SuppressionSet } from "@/lib/suppression/match";
import { familyFirst } from "@/lib/utils";

/** They bought different things, so they are called with a different offer. */
export const PAST_GROUPS = [
  { key: "builders", label: "Construction and design" },
  { key: "industry", label: "Industry" },
  { key: "other", label: "Other" },
] as const;
export type PastGroup = (typeof PAST_GROUPS)[number]["key"];

/** The asked group, else the first one with somebody in it. */
export function groupToShow(rows: { group: PastGroup }[], asked: string | undefined) {
  return PAST_GROUPS.find((g) => g.key === asked) ?? PAST_GROUPS.find((g) => rows.some((r) => r.group === g.key)) ?? PAST_GROUPS[0];
}

/** Those with the words in their name, contact, town or number; everybody when nothing is asked. */
export function searchPast<R extends Pick<PastRow, "name" | "contact" | "city" | "phone">>(rows: R[], q: string): R[] {
  const word = q.trim().toLowerCase(), digits = word.replace(/\D/g, "");
  if (!word) return rows;
  return rows.filter((r) => [r.name, r.contact, r.city].some((t) => t?.toLowerCase().includes(word)) || (digits.length > 3 && r.phone?.replace(/\D/g, "").includes(digits)));
}

/** Construction (F, one import wrote the word out) or engineering design (TEÁOR 71), then manufacturing (C). */
export function pastGroup(industryCode: string | null, teaorCode: string | null): PastGroup {
  const code = industryCode?.trim() ?? "";
  if (code === "F" || /^építő/i.test(code) || teaorCode?.trim().startsWith("71")) return "builders";
  return code === "C" ? "industry" : "other";
}

export interface PastContact {
  id: number; phone: string | null; email: string | null; isPrimary: boolean; endedAt: Date | null;
  person: { id: number; firstName: string; lastName: string; phone: string | null; email: string | null; deletedAt: Date | null };
}
export interface PastCompany {
  id: number; name: string; city: string | null; website: string | null; pipelineStatus: string | null;
  industryCode: string | null; teaorCode: string | null; contacts: PastContact[];
}
export interface InvoiceStat { count: number; lastYear: number | null; /** Net, in forints. Null: no price is known. */ bought?: number | null }
export interface PastRow {
  id: number; name: string; city: string | null; contact: string | null; phone: string | null;
  invoices: number; lastYear: number | null; bought: number | null; group: PastGroup;
  personId: number | null; contactId: number | null; lastCall: LastCall | null; resting: boolean;
}
export interface LastCall { outcome: string | null; at: Date }

/** The buttons after a call from this list, in the order they happen most. PROPOSAL copy. */
export const PAST_OUTCOMES = [
  { key: "no_answer", label: "Nem vette fel" },
  { key: "reached", label: "Elértem" },
  { key: "work", label: "Van munka" },
  { key: "bad_number", label: "Rossz szám" },
  { key: "do_not_call", label: "Ne keressük" },
] as const;
export type PastOutcome = (typeof PAST_OUTCOMES)[number]["key"];

const DAY = 86_400_000;
/** Unanswered comes back after 3 days (lib/outreach/queue), anyone we talked to or could not dial after 90. */
export function isResting(call: LastCall | null, now: Date): boolean {
  if (!call) return false;
  return now.getTime() - call.at.getTime() < (call.outcome === "no_answer" ? 3 : 90) * DAY;
}

/** PURE: called since 1 January, by the calendar in Budapest. */
export const calledThisYear = (call: LastCall | null, now: Date) => call != null && yearOf(call.at) === yearOf(now);
const yearOf = (d: Date) => new Date(budapestDay(d) * DAY).getUTCFullYear();

/** "nem vette fel" for the row, from the stored interaction outcome. */
export function lastCallLabel(outcome: string | null): string {
  if (outcome === "no_answer") return "no answer";
  if (outcome === "bad_number" || outcome === "wrong_number") return "wrong number";
  if (outcome === "wants" || outcome === "wants_offer" || outcome === "offer_accepted") return "has work";
  return "reached";
}

/**
 * Real jobs per company. A credit note is not a job, and it cancels one invoice of the same amount (the latest
 * one not after it), so a company whose only invoice was cancelled never bought. A partial credit cancels no job, only its part of the sum.
 */
export function invoiceStats(rows: { companyId: number; net: number | null; year: number | null; /** Not in forints: a job, but not in the sum. */ foreign?: boolean }[]): Map<number, InvoiceStat> {
  const jobs = new Map<number, { net: number | null; year: number | null }[]>();
  for (const r of rows) if (r.net == null || r.net >= 0) jobs.set(r.companyId, [...(jobs.get(r.companyId) ?? []), r]);
  for (const list of jobs.values()) list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  for (const c of rows) {
    if (c.net == null || c.net >= 0) continue;
    const list = jobs.get(c.companyId);
    const i = list?.findIndex((j) => j.net === -c.net! && (c.year == null || j.year == null || j.year <= c.year)) ?? -1;
    if (i >= 0) list!.splice(i, 1);
  }
  const sums = new Map<number, number>();
  for (const r of rows) if (r.net != null && !r.foreign) sums.set(r.companyId, (sums.get(r.companyId) ?? 0) + r.net);
  const out = new Map<number, InvoiceStat>();
  for (const [id, list] of jobs) if (list.length > 0) out.set(id, { count: list.length, lastYear: list.find((j) => j.year != null)?.year ?? null, bought: sums.get(id) ?? null });
  return out;
}

const numberOf = (n: string | null) => n?.replace(/\s/g, "").toUpperCase() ?? "";

/** Jobs paid in the CRM itself, as rows for invoiceStats. One invoice number is one sale: left out when that invoice was imported too. */
export function paidSales(jobs: { companyId: number; net: number | null; paidAt: Date; invoiceNumber: string | null }[], imported: (string | null)[]): { companyId: number; net: number | null; year: number }[] {
  const known = new Set(imported.map(numberOf));
  const sales = new Map<string, { companyId: number; net: number | null; year: number }>();
  jobs.forEach((j, i) => {
    const number = numberOf(j.invoiceNumber);
    if (j.net === 0 || (number && known.has(number))) return;
    const key = number ? `${j.companyId} ${number}` : `job ${i}`;
    const same = sales.get(key);
    sales.set(key, { companyId: j.companyId, net: same ? (same.net == null || j.net == null ? null : same.net + j.net) : j.net, year: Math.max(same?.year ?? 0, j.paidAt.getFullYear()) });
  });
  return [...sales.values()];
}

/** "https://www.ceg.hu/x" as an address on that domain, so the one suppression rule judges it. */
function siteAddress(website: string | null): string | null {
  const host = website?.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#:]/)[0];
  return host ? `x@${host}` : null;
}

/**
 * Companies we have invoiced, the most recent year first, then the most invoices. Left out: a company whose
 * domain asked not to be contacted, and one where every reachable contact asked the same. A suppressed
 * contact is never the one shown. A company in status 0 or 4 stays off, and so does one in `refused`:
 * it asked us not to call and has not asked for anything since. One called lately goes to the end, so the top of
 * the list is always who to call next.
 */
export function pastCustomers(companies: PastCompany[], stats: Map<number, InvoiceStat>, suppressed: SuppressionSet, now: Date, lastCalls: Map<number, LastCall> = new Map(), refused: Set<number> = new Set()): PastRow[] {
  const domains: SuppressionSet = { emails: new Set(), domains: suppressed.domains };
  const rows: PastRow[] = [];
  for (const c of companies) {
    const stat = stats.get(c.id);
    if (!stat || stat.count === 0) continue;
    if (c.pipelineStatus === "0" || c.pipelineStatus === "4" || refused.has(c.id)) continue;
    const lastCall = lastCalls.get(c.id) ?? null;
    const addresses = [siteAddress(c.website), ...c.contacts.flatMap((x) => splitAddresses(x.email, x.person.email))];
    if (addresses.some((a) => isSuppressed(a, domains))) continue;

    const current = c.contacts.filter((x) => (!x.endedAt || x.endedAt > now) && !x.person.deletedAt);
    const allowed = current.filter((x) => !splitAddresses(x.email, x.person.email).some((e) => isSuppressed(e, suppressed)));
    if (current.length > 0 && allowed.length === 0) continue;

    const best = allowed
      .map((x) => ({ x, phone: firstPhone(x.phone, x.person.phone) }))
      .sort((a, b) => Number(!!b.phone) - Number(!!a.phone) || Number(b.x.isPrimary) - Number(a.x.isPrimary) || a.x.id - b.x.id)[0];
    const name = best ? familyFirst(best.x.person) : null;
    rows.push({
      id: c.id, name: c.name, city: c.city, contact: name, phone: best?.phone ?? null,
      invoices: stat.count, lastYear: stat.lastYear, bought: stat.bought ?? null, group: pastGroup(c.industryCode, c.teaorCode),
      personId: best?.x.person.id ?? null, contactId: best?.x.id ?? null, lastCall, resting: isResting(lastCall, now),
    });
  }
  return rows.sort((a, b) =>
    Number(a.resting) - Number(b.resting)
    || (b.lastYear ?? 0) - (a.lastYear ?? 0)
    || b.invoices - a.invoices
    || Number(!!b.phone) - Number(!!a.phone)
    || a.name.localeCompare(b.name, "hu"));
}
