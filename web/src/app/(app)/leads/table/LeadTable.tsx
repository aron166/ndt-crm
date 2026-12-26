import { Suspense } from "react";
import Link from "next/link";
import { db } from "@/lib/db";
import { getSavedViews } from "@/app/actions/saved-views";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Table } from "@/components/frame/Table";
import { AddressFilters } from "@/components/pipeline/AddressFilters";
import { worksInTenant } from "@/lib/access/membership";
import { CreateLeadButton } from "../CreateLeadButton";
import { ViewSwitch } from "../ViewSwitch";
import { LeadDetail } from "../[id]/LeadDetail";
import { leadColumns, PhoneLine, sortOf } from "./columns";
import { LeadBand } from "./LeadBand";
import { LEAD_CAP, loadLeadRows } from "./load";
import { Panel } from "./Panel";
import { inScope, SHOWS, sortRows, tableHref, type Show, type TableQuery } from "./rows";
import s from "./table.module.css";

const SHOW_LABEL: Record<Show, string> = { open: "Open", today: "Due", check: "To check", closed: "Closed", all: "All" };
const paramsOf = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);

export async function LeadTable({ tenantId, query: asked }: { tenantId: number; query: TableQuery }) {
  const now = new Date();
  const [{ rows: all, total }, users, views] = await Promise.all([
    loadLeadRows(tenantId),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getSavedViews("lead"),
  ]);
  const query = { ...asked, lead: asked.lead != null && all.some((r) => r.id === asked.lead) ? asked.lead : null };
  const rows = sortRows(inScope(all, query, now).filter((r) => !query.kind || r.kind === query.kind), query.sort, query.desc);
  // The number of the open view is the length of the list; another view starts without a stage and a day, and says what it then shows.
  const fresh = (show: Show) => ({ show, kind: null, day: null });
  const picks = [
    { key: "source", label: "Source", value: query.source ?? "", options: [...new Set(all.map((r) => r.source))].sort((a, b) => a.localeCompare(b, "hu")).map((x) => ({ value: x, label: x })) },
    { key: "owner", label: "Owner", value: query.owner ?? "", options: [...users.map((u) => ({ value: String(u.id), label: u.name })), { value: "none", label: "No owner" }] },
  ];

  return (
    <>
      <PageHeader at="/leads" main={<CreateLeadButton />} />
      <Sheet>
        <LeadBand rows={all} query={query} now={now} />
        <AddressFilters
          path="/leads" params={paramsOf(tableHref(query))} current={query.show} search="Name, town, phone" picks={picks}
          views={SHOWS.map((k) => ({ key: k, label: SHOW_LABEL[k], count: k === query.show ? rows.length : inScope(all, { ...query, ...fresh(k) }, now).length, href: tableHref(query, fresh(k)) }))}
          end={<ViewSwitch current="list" listHref="/leads" boardHref="/leads?view=board" />}
        >
          <SavedViewsDropdown entityType="lead" basePath="/leads" currentParams={paramsOf(tableHref(query, { lead: null }))} views={views} />
        </AddressFilters>
        <Table
          label="Opportunities" rows={rows} cols={leadColumns(query, now)} rowKey={(r) => r.id}
          nameLabel="Client" nameSort={sortOf(query, "name")} name={(r) => r.name} about={(r) => r.title ?? ([r.person, r.town].filter(Boolean).join(", ") || r.wants)}
          href={(r) => tableHref(query, { lead: r.id })} phone={(r) => <PhoneLine r={r} now={now} />} on={(r) => r.id === query.lead}
          empty={<>No opportunity matches. <Link href="/leads" className="btn-text">Clear the filters</Link></>}
        />
        {total > LEAD_CAP && <p className={s.foot}>From the newest {LEAD_CAP.toLocaleString("en-GB")} of {total.toLocaleString("en-GB")} opportunities</p>}
      </Sheet>
      {query.lead != null && (
        <Panel key={query.lead}>
          <Suspense fallback={<p className={s.loading} role="status">Loading</p>}>
            <LeadDetail leadId={query.lead} closeHref={tableHref(query, { lead: null })} />
          </Suspense>
        </Panel>
      )}
    </>
  );
}
