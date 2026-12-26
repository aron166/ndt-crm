import type { Col } from "@/components/frame/Table";
import { StageCell } from "@/components/pipeline/StageCell";
import { StageMarks } from "@/components/sale-line/SaleLine";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import { isClosed, KIND_LABEL } from "@/lib/leads/kinds";
import { telHref } from "@/lib/phone";
import { formatRelativeTime } from "@/lib/utils";
import { CallCell } from "./CallCell";
import { tableHref, type LeadRow, type Sort, type TableQuery } from "./rows";
import s from "./table.module.css";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short" });

/** What happens next, in words: also why nobody calls, and why it was lost. */
export function nextOf(r: LeadRow): string | null {
  if (r.held || r.saidNo) return "Reply to check";
  if (isClosed(r)) return r.lostReason;
  if (r.paused) return r.pausedUntil ? `Paused until ${day.format(r.pausedUntil)}` : "Paused, no date";
  return en(r.nextAction) ?? "No next step";
}

function Due({ r, now }: { r: LeadRow; now: Date }) {
  if (!r.nextDue) return null;
  const due = dueLabel(r.nextDue, now);
  return <span className={due.late ? s.late : s.muted}>{due.text.replace(/^today (.+, late)$/, "$1")}</span>;
}

/** The second line of a row on a phone: "2 days late, first call". */
export function PhoneLine({ r, now }: { r: LeadRow; now: Date }) {
  const next = nextOf(r), due = r.nextDue && !isClosed(r) ? <Due r={r} now={now} /> : null;
  if (!due) return next ?? (r.closed && formatRelativeTime(r.closed));
  return <>{due}{next && `, ${next.charAt(0).toLowerCase()}${next.slice(1)}`}</>;
}

/** A tap on the head of a column orders the list by it, the second tap turns the order round. */
export const sortOf = (query: TableQuery, sort: Sort) =>
  ({ href: tableHref(query, { sort, desc: sort === query.sort ? !query.desc : sort === "closed" }), dir: sort === query.sort ? (query.desc ? "desc" as const : "asc" as const) : undefined });

export function leadColumns(query: TableQuery, now: Date): Col<LeadRow>[] {
  const sort = (by: Sort) => sortOf(query, by), over = query.show === "closed";
  return [
    { key: "stage", label: "Stage", width: 144, phone: "state", sort: sort("kind"), cell: (r) => (
      <StageCell marks={!r.conflict && !r.saidNo && <StageMarks kind={r.kind} />} quiet={r.kind === "lost"}>{r.conflict ? "Check the stage" : r.saidNo ? "Said no?" : KIND_LABEL[r.kind]}</StageCell>
    ) },
    // Beside an open lead its next step is there to read: the names need the room.
    ...(query.lead != null ? [] : [{ key: "next", label: over ? "Reason" : "Next step", width: over ? 190 : 150, cell: (r: LeadRow) => { const next = nextOf(r); return next && <span title={next}>{over ? next : next.replace(/ \([^)]*\)$/, "")}</span>; } }]),
    over
      ? { key: "due", label: "Closed", width: 110, sort: sort("closed"), cell: (r) => r.closed && <span className={s.muted}>{formatRelativeTime(r.closed)}</span> }
      : { key: "due", label: "Due", width: 120, sort: sort("next"), cell: (r) => !isClosed(r) && <Due r={r} now={now} /> },
    { key: "value", label: "Net, Ft", width: 92, num: true, phone: "value", sort: sort("value"), cell: (r) => (
      r.value == null ? <span className={s.muted}>no price</span> : <span title={r.offered ? "The price on the offer" : "Our estimate"}>{Math.round(r.value).toLocaleString("en-GB")}</span>
    ) },
    { key: "source", label: "Source", width: 126, drop: 1, sort: sort("source"), cell: (r) => <span className={s.muted} title={r.campaign ? `${r.source}, ${r.campaign}` : undefined}>{r.source}</span> },
    { key: "owner", label: "Owner", width: 84, drop: 3, sort: sort("owner"), cell: (r) => (r.owner ? <span className={s.muted}>{r.owner}</span> : "No owner") },
    { key: "calls", label: "Calls", width: 64, num: true, wide: true, sort: sort("calls"), cell: (r) => <span className={s.muted}>{r.calls}</span> },
    ...(over ? [] : [{ key: "last", label: "Last contact", width: 108, drop: 2 as const, sort: sort("last"), cell: (r: LeadRow) => <span className={s.muted}>{r.lastContact ? formatRelativeTime(r.lastContact) : "never"}</span> }]),
    { key: "created", label: "Received", width: 108, wide: true, sort: sort("created"), cell: (r) => <span className={s.muted}>{formatRelativeTime(r.created)}</span> },
    { key: "call", label: "Call", width: 50, bare: true, phone: "act", cell: (r) => {
      const tel = r.held || r.saidNo ? null : telHref(r.phone);
      return tel && <CallCell tel={tel} name={r.name} href={tableHref(query, { lead: r.id })} />;
    } },
  ];
}
