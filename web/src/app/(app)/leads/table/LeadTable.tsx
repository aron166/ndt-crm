import { Suspense } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { db } from "@/lib/db";
import { getSavedViews } from "@/app/actions/saved-views";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { Initials } from "@/components/ui/Initials";
import { Pipeline } from "@/components/pipeline/Pipeline";
import { Week } from "@/components/pipeline/Week";
import { weekOf } from "@/components/pipeline/week";
import { StageMarks } from "@/components/sale-line/SaleLine";
import { en } from "@/lib/en";
import { isClosed, JOB_LABEL, KIND_LABEL } from "@/lib/leads/kinds";
import { telHref } from "@/lib/phone";
import { formatDate, formatRelativeTime } from "@/lib/utils";
import { dueLabel } from "@/lib/due";
import { CreateLeadButton } from "../CreateLeadButton";
import { ViewSwitch } from "../ViewSwitch";
import { LeadDetail } from "../[id]/LeadDetail";
import { Panel } from "./Panel";
import { LEAD_CAP, loadLeadRows } from "./load";
import { CallCell } from "./CallCell";
import { LeadFilters } from "./LeadFilters";
import { inScope, perKind, SHOWS, sortRows, tableHref, type LeadRow, type Show, type Sort, type TableQuery } from "./rows";
import s from "./table.module.css";
import { worksInTenant } from "@/lib/access/membership";

const SHOW_LABEL: Record<Show, string> = { open: "Open", today: "Due today", check: "To check", closed: "Closed", all: "All" };
const PANEL_LABEL: Record<Show, string> = { open: "Open pipeline", today: "Due today", check: "To check", closed: "Closed", all: "All opportunities" };
const COLUMNS: { key: Sort; label: string; cls: string; num?: boolean }[] = [
  { key: "name", label: "Client", cls: s.cName },
  { key: "kind", label: "Stage", cls: s.cKind },
  { key: "next", label: "Next step", cls: s.cNext },
  { key: "value", label: "Value", cls: s.cValue, num: true },
  { key: "source", label: "Source", cls: s.cSource },
  { key: "owner", label: "Owner", cls: s.cOwner },
  { key: "calls", label: "Calls", cls: s.cCalls, num: true },
  { key: "last", label: "Last contact", cls: s.cLast },
  { key: "created", label: "Received", cls: s.cCreated },
];

export async function LeadTable({ tenantId, query }: { tenantId: number; query: TableQuery }) {
  const now = new Date();
  const [{ rows: all, total }, users, views] = await Promise.all([
    loadLeadRows(tenantId),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getSavedViews("lead"),
  ]);
  const scope = inScope(all, query, now);
  const counts = perKind(scope);
  const rows = sortRows(query.kind ? scope.filter((r) => r.kind === query.kind) : scope, query.sort, query.desc);
  const countOf = (show: Show) => inScope(all, { ...query, show }, now).length;
  const open = query.lead != null && all.some((r) => r.id === query.lead) ? query.lead : null;
  const current = Object.fromEntries(new URL(tableHref(query, { lead: null }), "http://x").searchParams);

  const week = weekOf(inScope(all, { ...query, show: "open", kind: null }, now).map((r) => r.nextDue), now);

  return (
    <div className={`mount ${s.root}`} data-canvas data-open={open != null || undefined}>
      <h1 className={s.sr}>Pipeline</h1>
      <div className={s.top}>
        <ViewSwitch current="list" listHref="/leads" boardHref="/leads?view=board" />
        <CreateLeadButton />
      </div>
      <div className={s.overview}>
        <Pipeline label={PANEL_LABEL[query.show]} counts={counts} priced={scope.filter((r) => r.value != null).length} current={query.kind} href={(kind) => tableHref(query, { kind })} />
        {open == null && <Week days={week} href={tableHref(query, { show: "today", kind: null })} />}
      </div>
      <div className={s.tools}>
        <nav className={s.shows} aria-label="Show">
          {SHOWS.map((k) => (
            <Link key={k} href={tableHref(query, { show: k, kind: null })} scroll={false} aria-current={k === query.show ? "page" : undefined} className={s.show}>
              {SHOW_LABEL[k]}<span className={s.n}>{countOf(k)}</span>
            </Link>
          ))}
        </nav>
        <LeadFilters query={query} sources={[...new Set(all.map((r) => r.source))].sort((a, b) => a.localeCompare(b, "hu"))} users={users}>
          <SavedViewsDropdown entityType="lead" basePath="/leads" currentParams={current} views={views} />
        </LeadFilters>
      </div>

      <div className={s.split} data-open={open != null || undefined}>
        <div className={s.wrap}>
          <table className={s.table}>
            <thead>
              <tr>
                {COLUMNS.map((c) => {
                  const on = c.key === query.sort;
                  return (
                    <th key={c.key} scope="col" className={c.cls} data-num={c.num || undefined} aria-sort={on ? (query.desc ? "descending" : "ascending") : undefined}>
                      <Link href={tableHref(query, { sort: c.key, desc: on ? !query.desc : false })} scroll={false}>
                        {c.label}{on && (query.desc ? <ArrowDown size={12} aria-hidden /> : <ArrowUp size={12} aria-hidden />)}
                      </Link>
                    </th>
                  );
                })}
                <th scope="col" className={s.cCall}><span className={s.sr}>Start a call</span></th>
              </tr>
            </thead>
            <tbody>{rows.map((r) => <Row key={r.id} r={r} now={now} query={query} open={r.id === open} />)}</tbody>
          </table>
          {rows.length === 0 && <p className={s.empty}>No opportunity matches. <Link href="/leads">Clear the filters</Link></p>}
          <p className={s.foot}>{rows.length} {rows.length === 1 ? "opportunity" : "opportunities"}{total > LEAD_CAP && `, from the newest ${LEAD_CAP} (${total} in all)`}</p>
        </div>
        {open != null && (
          <Panel key={open}>
            <Suspense key={open} fallback={<p className={s.empty}>Loading…</p>}>
              <LeadDetail leadId={open} closeHref={tableHref(query, { lead: null })} />
            </Suspense>
          </Panel>
        )}
      </div>
    </div>
  );
}

function Row({ r, now, query, open }: { r: LeadRow; now: Date; query: TableQuery; open: boolean }) {
  const due = r.nextDue ? dueLabel(r.nextDue, now) : null;
  const tel = r.held || r.saidNo ? null : telHref(r.phone);
  return (
    <tr aria-selected={open || undefined} data-late={due?.late || undefined}>
      <td className={s.cName}>
        <Link href={tableHref(query, { lead: r.id })} scroll={false} className={s.name}>{r.name}</Link>
        <span className={s.sub}>{[r.title, r.person, r.town, r.wants].filter(Boolean).join(", ")}</span>
      </td>
      <td className={s.cKind}>
        <span className={s.stage} data-k={r.kind}>{KIND_LABEL[r.kind]}</span>
        {r.conflict ? <span className={s.late}>Check the stage</span> : r.saidNo ? <span className={s.late}>Said no?</span> : r.pausedUntil ? <span className={s.sub}>Paused until {formatDate(r.pausedUntil)}</span> : r.job ? <span className={s.sub}>{JOB_LABEL[r.job]}</span> : <StageMarks kind={r.kind} />}
      </td>
      <td className={s.cNext}>
        <span className={s.line}>{r.held || r.saidNo ? "Reply to check" : en(r.nextAction) ?? (isClosed(r) ? "" : "No next step")}</span>
        {due && <span className={due.late ? s.late : s.sub}>{due.text}</span>}
      </td>
      <td className={s.cValue} data-num>{r.value != null && <><span className={s.sum}>{Math.round(r.value).toLocaleString("en-GB")}<small> Ft</small></span>{!r.offered && <span className={s.sub}>estimate</span>}</>}</td>
      <td className={s.cSource}><span className={s.line}>{r.source}</span>{r.campaign && <span className={s.sub}>{r.campaign}</span>}</td>
      <td className={s.cOwner}>{r.owner ? <span className={s.owner}><Initials name={r.owner} />{r.owner}</span> : <span className={s.late}>No owner</span>}</td>
      <td className={s.cCalls} data-num>{r.calls || <span className={s.none}>0</span>}</td>
      <td className={s.cLast}>{r.lastContact ? formatRelativeTime(r.lastContact) : <span className={s.none}>never</span>}</td>
      <td className={s.cCreated}>{formatRelativeTime(r.created)}</td>
      <td className={s.cCall}>{tel && <CallCell tel={tel} name={r.name} href={tableHref(query, { lead: r.id })} late={due?.late ?? false} />}</td>
    </tr>
  );
}
