import { budapestDay } from "@/lib/day";
import { ALL_KINDS, isClosedKind, isKind, type Kind } from "@/lib/leads/kinds";

// PURE: what the working table shows, in which order. The address is the only state, so a view can be saved or sent.

export interface LeadRow {
  id: number;
  name: string;
  person: string | null;
  town: string | null;
  phone: string | null;
  kind: Kind;
  /** Stage and outcome disagree. */
  conflict: boolean;
  /** The reply waits for a check: not a lead yet, nobody calls. */
  held: boolean;
  wants: string | null;
  nextAction: string | null;
  nextDue: Date | null;
  source: string;
  campaign: string | null;
  value: number | null;
  /** The value is a price the customer has, not our estimate. */
  offered: boolean;
  ownerId: number | null;
  owner: string | null;
  calls: number;
  lastContact: Date | null;
  created: Date;
}

export const SHOWS = ["open", "today", "check", "closed", "all"] as const;
export type Show = (typeof SHOWS)[number];
export const SORTS = ["next", "name", "kind", "source", "value", "calls", "last", "created", "owner"] as const;
export type Sort = (typeof SORTS)[number];

export interface TableQuery { show: Show; kind: Kind | null; source: string | null; owner: string | null; q: string; sort: Sort; desc: boolean; lead: number | null }
type Raw = Record<string, string | string[] | undefined>;

export function parseQuery(raw: Raw): TableQuery {
  const one = (k: string) => { const v = raw[k]; return (Array.isArray(v) ? v[0] : v)?.trim() || null; };
  const show = one("show"), kind = one("kind"), sort = one("sort"), lead = one("lead");
  return {
    show: (SHOWS as readonly (string | null)[]).includes(show) ? (show as Show) : "open",
    kind: isKind(kind) ? kind : null, source: one("source"), owner: one("owner"), q: one("q") ?? "",
    sort: (SORTS as readonly (string | null)[]).includes(sort) ? (sort as Sort) : "next",
    desc: one("dir") === "desc", lead: lead && /^\d{1,9}$/.test(lead) ? Number(lead) : null,
  };
}

/** The address of the same table with some things changed. Defaults stay out of it. */
export function tableHref(t: TableQuery, change: Partial<TableQuery> = {}): string {
  const n = { ...t, ...change };
  const q = new URLSearchParams();
  if (n.show !== "open") q.set("show", n.show);
  if (n.kind) q.set("kind", n.kind);
  if (n.source) q.set("source", n.source);
  if (n.owner) q.set("owner", n.owner);
  if (n.q) q.set("q", n.q);
  if (n.sort !== "next") q.set("sort", n.sort);
  if (n.desc) q.set("dir", "desc");
  if (n.lead) q.set("lead", String(n.lead));
  return q.size ? `/leads?${q}` : "/leads";
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const digits = (s: string) => s.replace(/\D/g, "");

function shows(r: LeadRow, show: Show, now: Date): boolean {
  if (show === "all") return true;
  if (show === "check") return r.held || r.conflict;
  if (show === "closed") return isClosedKind(r.kind);
  if (r.held || isClosedKind(r.kind)) return false;
  return show === "open" || (r.nextDue != null && budapestDay(r.nextDue) <= budapestDay(now));
}

/** Everything but the stage: the strip above the table counts exactly these. */
export function inScope(rows: LeadRow[], t: TableQuery, now: Date): LeadRow[] {
  const words = fold(t.q).split(/\s+/).filter(Boolean);
  const number = /^[\d\s+()/-]{4,}$/.test(t.q) ? digits(t.q).replace(/^(36|06)/, "") : null;
  return rows.filter((r) => {
    if (!shows(r, t.show, now)) return false;
    if (t.source && r.source !== t.source) return false;
    if (t.owner && String(r.ownerId ?? "none") !== t.owner) return false;
    if (number) return digits(r.phone ?? "").includes(number);
    const text = fold([r.name, r.person, r.town, r.wants, r.campaign, r.nextAction].filter(Boolean).join(" "));
    return words.every((w) => text.includes(w));
  });
}

const KEY: Record<Sort, (r: LeadRow) => number | string | null> = {
  next: (r) => r.nextDue?.getTime() ?? null, name: (r) => r.name, kind: (r) => ALL_KINDS.indexOf(r.kind), source: (r) => r.source,
  value: (r) => r.value, calls: (r) => r.calls, last: (r) => r.lastContact?.getTime() ?? null, created: (r) => r.created.getTime(), owner: (r) => r.owner,
};

/** An empty cell goes last in both directions; ties: the newest lead first. */
export function sortRows(rows: LeadRow[], sort: Sort, desc: boolean): LeadRow[] {
  const key = KEY[sort];
  return [...rows].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null || y == null) return x === y ? b.id - a.id : x == null ? 1 : -1;
    const d = typeof x === "string" ? x.localeCompare(String(y), "hu") : x - Number(y);
    return d === 0 ? b.id - a.id : desc ? -d : d;
  });
}

export function perKind(rows: LeadRow[]): Record<Kind, { count: number; value: number }> {
  const out = Object.fromEntries(ALL_KINDS.map((k) => [k, { count: 0, value: 0 }])) as Record<Kind, { count: number; value: number }>;
  for (const r of rows) { out[r.kind].count++; out[r.kind].value += r.value ?? 0; }
  return out;
}

// PROPOSAL copy
const SOURCE_LABEL: Record<string, string> = {
  explee: "E-mail kampány", cold_email: "E-mail kampány", corvid: "Corvid", web: "Weboldal", web_form: "Weboldal", landing: "Weboldal",
  telefon: "Telefon", phone: "Telefon", meta: "Hirdetés", facebook: "Hirdetés", google: "Hirdetés", referral: "Ajánlás", manual: "Kézzel felvéve",
};
/** One name per door, whatever the sender called it. An unknown one keeps its own name, so it is noticed. */
export function sourceLabel(source: string | null, channel: string | null): string {
  for (const s of [source, channel]) { const l = SOURCE_LABEL[(s ?? "").trim().toLowerCase()]; if (l) return l; }
  return source?.trim() || channel?.trim() || "Ismeretlen";
}
