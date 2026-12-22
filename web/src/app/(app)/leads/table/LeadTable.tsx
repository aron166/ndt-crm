import { Suspense } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { db } from "@/lib/db";
import { getSavedViews } from "@/app/actions/saved-views";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { PageHeader } from "@/components/astryx/PageHeader";
import { StageMarks } from "@/components/sale-line/SaleLine";
import { ALL_KINDS, KIND_LABEL } from "@/lib/leads/kinds";
import { telHref } from "@/lib/phone";
import { formatRelativeTime } from "@/lib/utils";
import { dueLabel } from "../../_today/today";
import { CreateLeadButton } from "../CreateLeadButton";
import { LeadDetail } from "../[id]/LeadDetail";
import { Panel } from "./Panel";
import { LEAD_CAP, loadLeadRows } from "./load";
import { CallCell } from "./CallCell";
import { LeadFilters } from "./LeadFilters";
import { inScope, perKind, SHOWS, sortRows, tableHref, type LeadRow, type Show, type Sort, type TableQuery } from "./rows";
import s from "./table.module.css";

// PROPOSAL copy: every word on this screen.
const SHOW_LABEL: Record<Show, string> = { open: "Nyitott", today: "Mai teendő", check: "Ellenőrizni", closed: "Lezárt", all: "Mind" };
const COLUMNS: { key: Sort; label: string; cls: string; num?: boolean }[] = [
  { key: "name", label: "Ügyfél", cls: s.cName },
  { key: "kind", label: "Szakasz", cls: s.cKind },
  { key: "next", label: "Következő lépés", cls: s.cNext },
  { key: "value", label: "Érték", cls: s.cValue, num: true },
  { key: "source", label: "Forrás", cls: s.cSource },
  { key: "owner", label: "Felelős", cls: s.cOwner },
  { key: "calls", label: "Hívás", cls: s.cCalls, num: true },
  { key: "last", label: "Utolsó kontakt", cls: s.cLast },
  { key: "created", label: "Érkezett", cls: s.cCreated },
];
const huf = (n: number) => `${Math.round(n).toLocaleString("hu-HU")} Ft`;
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("hu-HU", { maximumFractionDigits: 1 })} M Ft` : huf(n));

export async function LeadTable({ tenantId, query }: { tenantId: number; query: TableQuery }) {
  const now = new Date();
  const [{ rows: all, total }, users, views] = await Promise.all([
    loadLeadRows(tenantId),
    db.user.findMany({ where: { tenantId, email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getSavedViews("lead"),
  ]);
  const scope = inScope(all, query, now);
  const counts = perKind(scope);
  const rows = sortRows(query.kind ? scope.filter((r) => r.kind === query.kind) : scope, query.sort, query.desc);
  const countOf = (show: Show) => inScope(all, { ...query, show }, now).length;
  const open = query.lead != null && all.some((r) => r.id === query.lead) ? query.lead : null;
  const current = Object.fromEntries(new URL(tableHref(query, { lead: null }), "http://x").searchParams);

  return (
    <div className={`mount ${s.root}`} data-open={open != null || undefined}>
      <nav className={s.kinds} aria-label="Szakasz">
        {ALL_KINDS.map((k) => (
          <Link key={k} href={tableHref(query, { kind: k === query.kind ? null : k })} scroll={false} aria-current={k === query.kind ? "true" : undefined} data-k={k} data-empty={counts[k].count === 0 || undefined} className={s.kind}>
            <span className={s.kindName}>{KIND_LABEL[k]}</span>
            <span className={s.kindN}>{counts[k].count}</span>
            <span className={s.kindSum}>{counts[k].value > 0 ? short(counts[k].value) : ""}</span>
          </Link>
        ))}
      </nav>
      <PageHeader
        tab title="Leadek"
        actions={<CreateLeadButton />}
        filters={
          <>
          <nav className={s.shows} aria-label="Nézet">
            {SHOWS.map((k) => (
              <Link key={k} href={tableHref(query, { show: k, kind: null })} scroll={false} aria-current={k === query.show ? "page" : undefined} className={s.show}>
                {SHOW_LABEL[k]}<span className={s.n}>{countOf(k)}</span>
              </Link>
            ))}
            <Link href="/leads?view=board" className={s.show}>Tábla</Link>
          </nav>
          <LeadFilters query={query} sources={[...new Set(all.map((r) => r.source))].sort((a, b) => a.localeCompare(b, "hu"))} users={users}>
            <SavedViewsDropdown entityType="lead" basePath="/leads" currentParams={current} views={views} />
          </LeadFilters>
          </>
        }
      />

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
                <th scope="col" className={s.cCall}><span className={s.sr}>Hívás indítása</span></th>
              </tr>
            </thead>
            <tbody>{rows.map((r) => <Row key={r.id} r={r} now={now} query={query} open={r.id === open} />)}</tbody>
          </table>
          {rows.length === 0 && <p className={s.empty}>Nincs ilyen lead. <Link href="/leads">Szűrők törlése</Link></p>}
          <p className={s.foot}>{rows.length} lead{total > LEAD_CAP && `, a legújabb ${LEAD_CAP} közül (összesen ${total})`}</p>
        </div>
        {open != null && (
          <Panel key={open}>
            <Suspense key={open} fallback={<p className={s.empty}>Betöltés…</p>}>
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
    <tr aria-selected={open || undefined}>
      <td className={s.cName}>
        <Link href={tableHref(query, { lead: r.id })} scroll={false} className={s.name}>{r.name}</Link>
        <span className={s.sub}>{[r.person, r.town, r.wants].filter(Boolean).join(", ")}</span>
      </td>
      <td className={s.cKind}><span className={s.stage} data-k={r.kind}>{KIND_LABEL[r.kind]}</span>{r.conflict ? <span className={s.late}>Ellentmondás</span> : r.saidNo ? <span className={s.late}>Nem kéri?</span> : <StageMarks kind={r.kind} />}</td>
      <td className={s.cNext}>
        <span className={s.line}>{r.held || r.saidNo ? "Válasz, ellenőrizni" : r.nextAction ?? (r.kind === "paid" || r.kind === "lost" ? "" : "Nincs következő lépés")}</span>
        {due && <span className={due.late ? s.late : s.sub}>{due.text}</span>}
      </td>
      <td className={s.cValue} data-num>{r.value != null && <>{huf(r.value)}{!r.offered && <span className={s.sub}>becslés</span>}</>}</td>
      <td className={s.cSource}><span className={s.line}>{r.source}</span>{r.campaign && <span className={s.sub}>{r.campaign}</span>}</td>
      <td className={s.cOwner}>{r.owner ?? <span className={s.late}>nincs</span>}</td>
      <td className={s.cCalls} data-num>{r.calls || <span className={s.none}>0</span>}</td>
      <td className={s.cLast}>{r.lastContact ? formatRelativeTime(r.lastContact) : <span className={s.none}>még nem volt</span>}</td>
      <td className={s.cCreated}>{formatRelativeTime(r.created)}</td>
      <td className={s.cCall}>{tel && <CallCell tel={tel} name={r.name} href={tableHref(query, { lead: r.id })} late={due?.late ?? false} />}</td>
    </tr>
  );
}
