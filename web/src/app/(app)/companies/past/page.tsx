import Link from "next/link";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { UrlSearch } from "@/components/UrlSearch";
import { CreateLeadButton } from "../../leads/CreateLeadButton";
import { PastCallList } from "./PastCallList";
import { groupToShow, PAST_GROUPS, searchPast } from "./past";
import { getPastCustomers } from "./queries";

export const metadata = { title: "Past clients" };

const PAGE_SIZE = 50;

/** Companies we have already invoiced, the warmest call list there is. */
export default async function PastCustomersPage({ searchParams }: { searchParams: Promise<{ page?: string; group?: string; q?: string }> }) {
  const params = await searchParams;
  const now = new Date();
  const q = [params.q].flat()[0]?.trim() ?? "";
  const all = await getPastCustomers(now);
  const found = searchPast(all, q);
  const group = groupToShow(found, params.group);
  const inGroup = found.filter((r) => r.group === group.key);
  const pages = Math.max(1, Math.ceil(inGroup.length / PAGE_SIZE));
  const asked = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.min(Math.max(1, asked), pages) : 1;
  const href = (key: string, p = 1) => `/companies/past?${new URLSearchParams({ group: key, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <PageHeader at="/companies/past" main={<CreateLeadButton />} />
      <Sheet>
        {all.length > 0 && <FilterRow
          label="Customer group" current={group.key} search={<UrlSearch label="Company, person, town" value={q} />}
          views={PAST_GROUPS.map((g) => ({ key: g.key, label: g.label, href: href(g.key), count: found.filter((r) => r.group === g.key).length }))}
        />}
        <PastCallList
          rows={inGroup.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)} now={now}
          empty={all.length === 0 ? <>Nobody has paid yet. A company comes here after its first paid job. <Link href="/work" className="btn-text">Open the jobs</Link></>
            : q ? <>Nobody matches. <Link href="/companies/past" className="btn-text">Clear the search</Link></> : "No past clients in this group."}
        />
        <Pager page={page} size={PAGE_SIZE} total={inGroup.length} href={(p) => href(group.key, p)} />
      </Sheet>
    </>
  );
}
