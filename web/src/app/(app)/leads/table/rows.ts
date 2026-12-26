import { budapestDay } from "@/lib/day";
import { isLate, isLongOverdue } from "@/lib/due";
import { ALL_KINDS, isClosed, isKind, type Kind } from "@/lib/leads/kinds";
import { dayOf, isDayKey, type DayKey } from "@/components/pipeline/week";
import { isTier, type LeadTier } from "@/lib/leads/tier";

// PURE: what the working table shows, in which order. The address is the only state, so a view can be saved or sent.

export interface LeadRow {
  id: number;
  name: string;
  person: string | null;
  town: string | null;
  phone: string | null;
  kind: Kind;
  /** The stage of this business it stands at, where the kinds say less ("Meeting booked"). */
  status: string | null;
  tier: string | null;
  /** Nobody works on it now. The stage stays. */
  paused: boolean;
  /** Nobody works on it before this day; null on a paused one: nobody set one. */
  pausedUntil: Date | null;
  /** What it is about. */
  title: string | null;
  /** Stage and outcome disagree. */
  conflict: boolean;
  /** The reply waits for a check: not a lead yet, nobody calls. */
  held: boolean;
  /** Their last mail reads as a no: a person decides whether the lead closes. */
  saidNo: boolean;
  wants: string | null;
  nextAction: string | null;
  /** When it falls (stepDues): the day it is taken up again when it is paused, with an hour only when that was agreed. */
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
  closed: Date | null;
  /** Why it was lost, in words. */
  lostReason: string | null;
}

export const SHOWS = ["open", "today", "check", "paused", "closed", "all"] as const;
export type Show = (typeof SHOWS)[number];
export const SORTS = ["next", "name", "kind", "source", "value", "calls", "last", "created", "owner", "closed"] as const;
export type Sort = (typeof SORTS)[number];

export interface TableQuery {
  show: Show; kind: Kind | null; /** Whose next step falls on this day. */ day: DayKey | null; source: string | null; owner: string | null; tier: LeadTier | null; q: string; sort: Sort; desc: boolean; lead: number | null;
  /** The same ones as cards in their stages. */
  board: boolean;
  /** Of what is over: the open ones stand on one page. */
  page: number;
}
/** Where the board's own views from before it had those of the list are now. "queue" and "board" are not views of what is shown. */
const OLD_VIEW: Record<string, { show: Show; kind?: Kind }> = { closed: { show: "closed" }, converted: { show: "closed" }, lost: { show: "closed", kind: "lost" }, recall: { show: "paused" } };
/** What is open goes by its next step, what is over by its end, the last one first. */
const firstSort = (show: Show): Sort => (show === "closed" ? "closed" : "next");
const firstDesc = (sort: Sort) => sort === "closed";
/** Saved views from before the V2 stages. */
const OLD_KIND: Record<string, Kind> = { contact: "working", ordered: "accepted", done: "accepted", paid: "accepted" };
type Raw = Record<string, string | string[] | undefined>;

export function parseQuery(raw: Raw): TableQuery {
  const one = (k: string) => { const v = raw[k]; return (Array.isArray(v) ? v[0] : v)?.trim() || null; };
  const old = OLD_VIEW[one("view") ?? ""], show = one("show") ?? old?.show ?? null, asked = one("kind") ?? old?.kind ?? null, owner = one("owner"), tier = one("tier"), page = one("page");
  const kind = OLD_KIND[asked ?? ""] ?? asked;
  const by = one("sort"), dir = one("dir"), lead = one("lead"), day = one("day");
  const shown = (SHOWS as readonly (string | null)[]).includes(show) ? (show as Show) : "open";
  const sort = (SORTS as readonly (string | null)[]).includes(by) ? (by as Sort) : firstSort(shown);
  return {
    show: shown,
    kind: isKind(kind) ? kind : null, day: isDayKey(day) ? day : null, source: one("source"), owner: owner === "all" ? null : owner, tier: isTier(tier) ? tier : null, q: one("q") ?? "",
    sort, desc: dir ? dir === "desc" : firstDesc(sort), lead: lead && /^\d{1,9}$/.test(lead) ? Number(lead) : null,
    board: one("view") === "board", page: page && /^[1-9]\d{0,4}$/.test(page) ? Number(page) : 1,
  };
}

/** The address of the same table with some things changed. Defaults stay out of it. Another list starts at its first page; opening a row does not leave the page. */
export function tableHref(t: TableQuery, change: Partial<TableQuery> = {}): string {
  const n = { ...t, ...change };
  // Another view starts in its own order, unless somebody chose one.
  if (n.show !== t.show && !change.sort && t.sort === firstSort(t.show)) { n.sort = firstSort(n.show); n.desc = firstDesc(n.sort); }
  if (change.page == null && Object.keys(change).some((k) => k !== "lead")) n.page = 1;
  const q = new URLSearchParams();
  if (n.board) q.set("view", "board");
  if (n.show !== "open") q.set("show", n.show);
  if (n.kind) q.set("kind", n.kind);
  if (n.day) q.set("day", n.day);
  if (n.source) q.set("source", n.source);
  if (n.owner) q.set("owner", n.owner);
  if (n.tier) q.set("tier", n.tier);
  if (n.q) q.set("q", n.q);
  if (n.sort !== firstSort(n.show)) q.set("sort", n.sort);
  if (n.desc !== firstDesc(n.sort)) q.set("dir", n.desc ? "desc" : "asc");
  if (n.page > 1) q.set("page", String(n.page));
  if (n.lead) q.set("lead", String(n.lead));
  return q.size ? `/leads?${q}` : "/leads";
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const digits = (s: string) => s.replace(/\D/g, "");

function shows(r: LeadRow, show: Show, now: Date): boolean {
  if (show === "all") return true;
  if (show === "check") return r.held || r.conflict || r.saidNo;
  if (show === "closed") return isClosed(r);
  if (show === "paused") return r.paused && !isClosed(r);
  if (r.held || r.saidNo || isClosed(r)) return false;
  return show === "open" || (r.nextDue != null && budapestDay(r.nextDue) <= budapestDay(now));
}

/** Everything but the stage: the line above the table counts exactly these. */
export function inScope(rows: LeadRow[], t: TableQuery, now: Date): LeadRow[] {
  const words = fold(t.q).split(/\s+/).filter(Boolean);
  const number = /^[\d\s+()/-]{4,}$/.test(t.q) ? digits(t.q).replace(/^(36|06)/, "") : null;
  return rows.filter((r) => {
    if (!shows(r, t.show, now)) return false;
    if (t.day && dayOf(r.nextDue, now) !== t.day) return false;
    if (t.source && r.source !== t.source) return false;
    if (t.owner && String(r.ownerId ?? "none") !== t.owner) return false;
    if (t.tier && r.tier !== t.tier) return false;
    if (number) return digits(r.phone ?? "").includes(number);
    const text = fold([r.name, r.person, r.town, r.title, r.wants, r.campaign, r.nextAction].filter(Boolean).join(" "));
    return words.every((w) => text.includes(w));
  });
}

const KEY: Record<Sort, (r: LeadRow) => number | string | null> = {
  next: (r) => (isClosed(r) ? null : r.nextDue?.getTime() ?? null), name: (r) => r.name, kind: (r) => ALL_KINDS.indexOf(r.kind), source: (r) => r.source,
  value: (r) => r.value, calls: (r) => r.calls, last: (r) => r.lastContact?.getTime() ?? null, created: (r) => r.created.getTime(), owner: (r) => r.owner,
  closed: (r) => r.closed?.getTime() ?? null,
};

/** In whose turn it is, the same as on the dashboard: late ones of this week, what is still ahead today, the old backlog (it never buries this week's calls), the days ahead. */
const turn = (r: LeadRow, now: Date): number => {
  if (!r.nextDue || isClosed(r)) return 4;
  return isLongOverdue(r.nextDue, now) ? 2 : isLate(r.nextDue, now) ? 0 : budapestDay(r.nextDue) === budapestDay(now) ? 1 : 3;
};

/** An empty cell goes last in both directions; ties: the newest lead first. By due date upwards is the order to call in. */
export function sortRows(rows: LeadRow[], sort: Sort, desc: boolean, now: Date): LeadRow[] {
  const key = KEY[sort], turns = sort === "next" && !desc ? new Map(rows.map((r) => [r.id, turn(r, now)])) : null;
  return [...rows].sort((a, b) => {
    if (turns && turns.get(a.id) !== turns.get(b.id)) return turns.get(a.id)! - turns.get(b.id)!;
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

/** The stages a view is cut into, over the list and as the columns of the board. Among the open ones nothing is accepted or lost: a "0" there would say nobody ever said yes. */
export const kindsIn = (query: Pick<TableQuery, "show" | "kind">, counts: ReturnType<typeof perKind>): Kind[] =>
  ALL_KINDS.filter((k) => (query.show !== "closed" && !isClosed({ kind: k })) || (query.show === "closed" && isClosed({ kind: k })) || counts[k].count > 0 || k === query.kind);

export { sourceLabel } from "@/lib/leads/sources";
