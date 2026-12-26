import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { getSavedViews } from "@/app/actions/saved-views";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { AddressFilters } from "@/components/pipeline/AddressFilters";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";
import { getActor } from "@/lib/actor";
import { db } from "@/lib/db";
import { TIER_LABEL, TIERS } from "@/lib/leads/tier";
import { Board } from "./board/Board";
import { CallbackStrip } from "./CallbackStrip";
import { CreateLeadButton } from "./CreateLeadButton";
import { LeadDetail } from "./[id]/LeadDetail";
import { LeadBand } from "./table/LeadBand";
import { LeadTable } from "./table/LeadTable";
import { closedTally, loadLeadRows } from "./table/load";
import { Panel } from "./table/Panel";
import { inScope, parseQuery, SHOWS, sortRows, tableHref, type Show, type TableQuery } from "./table/rows";
import { ViewSwitch } from "./ViewSwitch";
import s from "./table/table.module.css";

export const metadata: Metadata = { title: "Sales" };

const SHOW_LABEL: Record<Show, string> = { open: "Open", today: "Due", check: "To check", paused: "Paused", closed: "Closed", all: "All" };
const isOver = (show: Show) => show === "closed" || show === "all";
const paramsOf = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);

/** The opportunities as a list, or with ?view=board as cards in their stages. The band, the views, the filters and every number are the same over both. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [tenantId, params] = await Promise.all([currentTenantId(), searchParams]);
  const now = new Date(), asked = parseQuery(params);
  const me = asked.owner === "me" || asked.board ? (await getActor(tenantId)).userId : null;
  // What is over is read only to be shown or searched; else its number is enough.
  const reads = isOver(asked.show) || asked.q !== "";
  const [{ rows: open }, { rows: closed }, tally, users, views, there] = await Promise.all([
    loadLeadRows(tenantId, "open"), reads ? loadLeadRows(tenantId, "closed") : { rows: [] }, closedTally(tenantId),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getSavedViews("lead"),
    asked.lead != null ? db.lead.count({ where: { tenantId, id: asked.lead } }) : 0,
  ]);
  const query: TableQuery = { ...asked, owner: asked.owner === "me" ? String(me ?? "nobody") : asked.owner, lead: there ? asked.lead : null };
  const all = [...open, ...closed], scope = inScope(all, query, now), rows = sortRows(query.kind ? scope.filter((r) => r.kind === query.kind) : scope, query.sort, query.desc, now);
  // Another view starts without a stage and a day, and says what it then shows. The open one says how long the list is.
  const fresh = (show: Show) => ({ show, kind: null, day: null });
  const count = (show: Show) => (show === query.show ? rows.length : inScope(all, { ...query, ...fresh(show) }, now).length + (isOver(show) && !reads ? tally(query) : 0));
  const sources = [...new Set([...open.map((r) => r.source), ...tally.sources])].sort((a, b) => a.localeCompare(b, "hu"));
  const here = paramsOf(tableHref(query, { page: 1 }));
  return (
    <>
      <PageHeader at="/leads" main={<CreateLeadButton />} />
      <Sheet>
        <LeadBand rows={all} query={query} now={now} />
        <AddressFilters
          path="/leads" params={here} current={query.show} search="Name, town, phone"
          views={SHOWS.map((k) => ({ key: k, label: SHOW_LABEL[k], count: count(k), href: tableHref(query, fresh(k)) }))}
          picks={[
            { key: "source", label: "Source", value: query.source ?? "", options: sources.map((x) => ({ value: x, label: x })) },
            { key: "owner", label: "Owner", value: query.owner ?? "", options: [...users.map((u) => ({ value: String(u.id), label: u.name })), { value: "none", label: "No owner" }] },
            { key: "tier", label: "Tier", value: query.tier ?? "", options: TIERS.map((t) => ({ value: t, label: `${t}: ${TIER_LABEL[t]}` })) },
          ]}
          end={<ViewSwitch current={query.board ? "board" : "list"} listHref={tableHref(query, { board: false })} boardHref={tableHref(query, { board: true, lead: null })} />}
        >
          <SavedViewsDropdown entityType="lead" basePath="/leads" currentParams={paramsOf(tableHref(query, { page: 1, lead: null }))} views={views} />
          {query.board && <Link href="/leads/setup" className="btn sm icon ghost" aria-label="Stages and questions" title="Stages and questions"><Settings2 aria-hidden /></Link>}
        </AddressFilters>
        {query.board && <CallbackStrip userId={me} />}
        {query.board ? <Board tenantId={tenantId} rows={rows} query={query} now={now} /> : <LeadTable rows={rows} query={query} now={now} paged={isOver(query.show)} />}
      </Sheet>
      <Panel lead={query.lead} row={tableHref(query, { lead: query.lead })} close={tableHref(query, { lead: null })}>
        {query.lead != null && (
          <Suspense key={query.lead} fallback={<p className={s.loading} role="status">Loading</p>}>
            <LeadDetail leadId={query.lead} closeHref={tableHref(query, { lead: null })} />
          </Suspense>
        )}
      </Panel>
    </>
  );
}
