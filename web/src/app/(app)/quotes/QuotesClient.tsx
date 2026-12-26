import Link from "next/link";
import { FileText, HardHat } from "lucide-react";
import type { QuoteListItem } from "@/app/actions/quotes";
import { CallIcon } from "@/components/CallIcon";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Table, type Col } from "@/components/frame/Table";
import { Mark, type MarkTone } from "@/components/Mark";
import { UrlSearch } from "@/components/UrlSearch";
import { en } from "@/lib/en";
import { telHref } from "@/lib/phone";
import { quoteStatusLabel } from "@/lib/quotes/status";
import { daysSince, isStale, shownState } from "@/lib/quotes/waiting";
import { shortDate } from "@/lib/short-date";
import { CreateLeadButton } from "../leads/CreateLeadButton";
import { OffersBand } from "./OffersBand";
import s from "./quotes.module.css";

const STATES = ["draft", "sent", "accepted", "rejected", "expired", "lost", "won"] as const;
/** These have a view even when nothing stands in them. */
const ALWAYS = ["draft", "sent", "accepted"];
const TONE: Record<string, MarkTone> = { sent: "offer", accepted: "accepted", rejected: "lost", expired: "lost", lost: "lost", won: "quiet" };
/** "Sale won": they said yes to another offer. */
const labelOf = (state: string) => (state === "lost" ? "Sale lost" : state === "won" ? "Sale won" : quoteStatusLabel(state));
const price = (q: QuoteListItem) => (q.netAmount > 0 ? `${Math.round(q.netAmount).toLocaleString("en-GB")}${q.currency === "HUF" ? "" : ` ${q.currency}`}` : <span className={s.quiet}>No price</span>);
const pdf = (q: QuoteListItem) => (q.leadId != null ? `/leads/${q.leadId}/offers/${q.id}/pdf` : `/quotes/${q.id}/pdf`);

/** Every offer, by its state. What waits for an answer stands with the longest wait on top. */
export function QuotesClient({ quotes, status, search = "", now = new Date() }: { quotes: QuoteListItem[]; status?: string; search?: string; now?: Date }) {
  const state = STATES.find((x) => x === status) ?? null;
  const word = search.trim().toLowerCase();
  const found = word ? quotes.filter((q) => [q.companyName, q.title, en(q.title), q.quoteNumber].some((t) => t.toLowerCase().includes(word))) : quotes;
  const at = (key: string) => found.filter((q) => shownState(q) === key);
  const rows = state === "sent" ? at("sent").sort((a, b) => a.lastAt.getTime() - b.lastAt.getTime()) : state ? at(state) : found;
  const href = (key?: string) => { const p = new URLSearchParams({ ...(key ? { status: key } : {}), ...(word ? { q: search } : {}) }).toString(); return p ? `/quotes?${p}` : "/quotes"; };

  const cols: Col<QuoteListItem>[] = [
    { key: "number", label: "Number", width: 136, drop: 1, cell: (q) => q.quoteNumber },
    { key: "state", label: "State", width: 124, phone: "state", cell: (q) => <Mark tone={TONE[shownState(q)]}>{labelOf(shownState(q))}</Mark> },
    { key: "date", label: "Since", width: 176, cell: (q) => <Since q={q} now={now} /> },
    { key: "do", label: "Papers", width: 84, bare: true, hover: true, cell: (q) => (
      <span className={s.do}>
        {q.workId != null && <Link href={`/work/${q.workId}`} className="btn sm icon ghost" aria-label={`Job of ${q.companyName}`} title="Open the job"><HardHat aria-hidden /></Link>}
        <a href={pdf(q)} target="_blank" rel="noreferrer" className="btn sm icon ghost" aria-label={`PDF of ${q.quoteNumber}`} title="Open the PDF"><FileText aria-hidden /></a>
      </span>
    ) },
    { key: "call", label: "Call", width: 50, bare: true, hover: true, phone: "act", cell: (q) => shownState(q) === "sent" && telHref(q.phone) && <CallIcon phone={q.phone} name={q.companyName} behind={q.leadId != null ? `/leads/${q.leadId}?mode=call` : undefined} /> },
    { key: "price", label: "Net, Ft", width: 128, num: true, phone: "value", cell: price },
  ];

  return (
    <>
      <PageHeader at="/quotes" main={<CreateLeadButton />} />
      <Sheet>
        {quotes.length > 0 && <OffersBand quotes={quotes} now={now} />}
        {quotes.length > 0 && <FilterRow
          views={[{ key: "all", label: "All", href: href(), count: found.length }, ...STATES.filter((k) => ALWAYS.includes(k) || k === state || at(k).length > 0).map((k) => ({ key: k, label: labelOf(k), href: href(k), count: at(k).length }))]}
          current={state ?? "all"} search={<UrlSearch label="Customer, subject, number" value={search} />}
        />}
        <Table
          label="Offers" nameLabel="Customer" rows={rows} cols={cols} rowKey={(q) => q.id} name={(q) => q.companyName} about={(q) => en(q.title)}
          href={(q) => (q.leadId != null ? `/leads/${q.leadId}` : `/quotes/${q.id}`)}
          phone={(q) => <><Since q={q} now={now} />{shownState(q) !== "sent" && <>, {en(q.title)}</>}</>}
          empty={quotes.length === 0 ? <>No offers yet. Offers are made on an opportunity. <Link href="/leads" className="btn-text">Open the pipeline</Link></>
            : word ? <>No offer matches. <Link href="/quotes" className="btn-text">Clear the search</Link></> : "No offers in this state."}
        />
      </Sheet>
    </>
  );
}

/** The day it came to this state; for one that is out also how long that is, or in rust that the day it was good until has passed. */
function Since({ q, now }: { q: QuoteListItem; now: Date }) {
  const day = shortDate(q.lastAt, now), days = daysSince(q.lastAt, now);
  if (shownState(q) !== "sent") return day;
  if (isStale(q, now)) return <span className={s.late}>expired {shortDate(q.validUntil!, now)}</span>;
  return <>{day}<span className={s.quiet}>, {days === 0 ? "today" : `${days} ${days === 1 ? "day" : "days"} ago`}</span></>;
}
