import Link from "next/link";
import { Pager } from "@/components/frame/Pager";
import { Table } from "@/components/frame/Table";
import { leadColumns, PhoneLine, sortOf } from "./columns";
import { tableHref, type LeadRow, type TableQuery } from "./rows";

const PAGE_SIZE = 50;

/** The list. What is open stands on one page, so nothing that waits is behind a link; what is over has pages. */
export function LeadTable({ rows, query, now, paged }: { rows: LeadRow[]; query: TableQuery; now: Date; paged: boolean }) {
  const { page } = query;
  return (
    <>
      <Table
        label="Opportunities" rows={paged ? rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : rows} cols={leadColumns(query, now)} rowKey={(r) => r.id}
        nameLabel="Customer" nameSort={sortOf(query, "name")} name={(r) => r.name} about={(r) => r.title ?? ([r.person, r.town].filter(Boolean).join(", ") || r.wants)}
        href={(r) => tableHref(query, { lead: r.id })} phone={(r) => <PhoneLine r={r} now={now} />} on={(r) => r.id === query.lead}
        empty={<>No opportunity matches. <Link href="/leads" className="btn-text">Clear the filters</Link></>}
      />
      {paged && <Pager page={page} size={PAGE_SIZE} total={rows.length} href={(p) => tableHref(query, { page: p, lead: null })} />}
    </>
  );
}
