import Link from "next/link";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { UrlSearch } from "@/components/UrlSearch";
import { CreateLeadButton } from "../../leads/CreateLeadButton";
import { PastBand } from "./PastBand";
import { PastCallList } from "./PastCallList";
import { calledThisYear, groupToShow, PAST_GROUPS, searchPast } from "./past";
import { getPastCustomers } from "./queries";

export const metadata = { title: "Past customers" };

const PAGE_SIZE = 50;
const ALL = { key: "all", label: "All" } as const;

/** Companies we have already invoiced, the warmest call list there is. */
export default async function PastCustomersPage({ searchParams }: { searchParams: Promise<{ page?: string; group?: string; q?: string; called?: string }> }) {
  const params = await searchParams;
  const now = new Date();
  const q = [params.q].flat()[0]?.trim() ?? "";
  const all = await getPastCustomers(now);
  // "Not called this year" is asked over all groups, so its number is what the list then shows.
  const everyone = searchPast(all, q), waiting = everyone.filter((r) => !calledThisYear(r.lastCall, now));
  const uncalled = params.called === "no", found = uncalled ? waiting : everyone;
  const group = params.group === ALL.key ? ALL : groupToShow(found, params.group);
  const inGroup = group === ALL ? found : found.filter((r) => r.group === group.key);
  const pages = Math.max(1, Math.ceil(inGroup.length / PAGE_SIZE));
  const asked = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.min(Math.max(1, asked), pages) : 1;
  const href = (key: string, p = 1, no = uncalled) => `/companies/past?${new URLSearchParams({ group: key, ...(no ? { called: "no" } : {}), ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <PageHeader at="/companies/past" main={<CreateLeadButton />} />
      <Sheet>
        {all.length > 0 && <PastBand waiting={waiting} all={everyone.length} on={uncalled} href={href(ALL.key, 1, !uncalled)} />}
        {all.length > 0 && <FilterRow
          label="Customer group" current={group.key} search={<UrlSearch label="Company, person, town" value={q} />}
          views={[ALL, ...PAST_GROUPS].map((g) => ({ key: g.key, label: g.label, href: href(g.key), count: g === ALL ? found.length : found.filter((r) => r.group === g.key).length }))}
        />}
        <PastCallList
          rows={inGroup.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)} now={now}
          empty={all.length === 0 ? <>Nobody has paid yet. A company comes here after its first paid job. <Link href="/work" className="btn-text">Open the jobs</Link></>
            : q ? <>Nobody matches. <Link href="/companies/past" className="btn-text">Clear the search</Link></> : uncalled && waiting.length === 0 ? <>Everyone has been called this year. <Link href="/companies/past" className="btn-text">Show all</Link></> : "Nobody in this group."}
        />
        <Pager page={page} size={PAGE_SIZE} total={inGroup.length} href={(p) => href(group.key, p)} />
      </Sheet>
    </>
  );
}
