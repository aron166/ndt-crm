import type { Company } from "@prisma/client";
import Link from "next/link";
import { getSavedViews } from "@/app/actions/saved-views";
import { CreateCompanyButton } from "@/components/CreateCompanyButton";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { Table, type Col } from "@/components/frame/Table";
import { Mark } from "@/components/Mark";
import { Due } from "@/components/next-step/Due";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { TagFilter } from "@/components/tags/TagFilter";
import { UrlSearch } from "@/components/UrlSearch";
import { currentTenantId } from "@/lib/access/current";
import { parseCompanyFilters, serializeCompanyFilters, type CompanyFilters } from "@/lib/companies/filters";
import { resolveCompanyWhere } from "@/lib/companies/resolve";
import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { nextStepIn } from "@/lib/next-steps";
import { formatRelativeTime } from "@/lib/utils";
import { CompanyActiveFilters } from "./CompanyActiveFilters";
import { CompanyFilterBar } from "./CompanyFilterBar";
import { activeChips } from "./filter-groups";
import { loadFacets } from "./facets";
import { stateOf } from "./states";

export const metadata = { title: "Companies" };

const PAGE_SIZE = 50;
const query = (f: CompanyFilters) => new URLSearchParams(serializeCompanyFilters(f)).toString();

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const asked = Number.parseInt([params.page].flat()[0] ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.max(1, asked) : 1;
  const filters = parseCompanyFilters(params);
  const everyone = { ...filters, neverContacted: false }, neverCalled = { ...filters, neverContacted: true };
  const [where, whereAll, whereNever] = await Promise.all([filters, everyone, neverCalled].map((f) => resolveCompanyWhere(f, tenantId)));

  const [companies, all, never, savedViews, facets] = await Promise.all([
    db.company.findMany({ where, orderBy: { name: "asc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.company.count({ where: whereAll }),
    db.company.count({ where: whereNever }),
    getSavedViews("company"),
    loadFacets(tenantId),
  ]);
  const now = new Date();
  const steps = await nextStepIn(tenantId, "company", companies.map((c) => c.id));
  const total = filters.neverContacted ? never : all;
  const chips = activeChips(filters, facets), serialized = serializeCompanyFilters(filters);
  const filtered = Object.keys(serialized).length > 0;

  const cols: Col<Company>[] = [
    { key: "step", label: "Next step", width: 224, cell: (c) => en(steps.get(c.id)?.title) },
    { key: "due", label: "Due", width: 112, phone: "value", cell: (c) => { const step = steps.get(c.id); return step && <Due at={step.due} now={now} />; } },
    { key: "state", label: "State", width: 132, phone: "state", cell: (c) => { const at = stateOf(c.pipelineStatus); return at && <Mark tone={at.tone}>{at.label}</Mark>; } },
    { key: "last", label: "Last contact", width: 124, drop: 2, cell: (c) => c.lastInteractionDate && formatRelativeTime(c.lastInteractionDate) },
    { key: "town", label: "Town", width: 128, cell: (c) => c.city },
    { key: "county", label: "County", width: 188, drop: 3, cell: (c) => c.county },
    { key: "tax", label: "Tax number", width: 140, drop: 1, cell: (c) => c.vatNumber },
  ];
  // A column nobody on this page fills is not there.
  const filled = cols.filter((col) => companies.some((c) => col.cell(c)));

  return (
    <>
      <PageHeader at="/companies" main={<CreateCompanyButton />} />
      <Sheet>
        <FilterRow
          views={[{ key: "all", label: "All", href: `/companies?${query(everyone)}`, count: all }, { key: "never", label: "Never contacted", href: `/companies?${query(neverCalled)}`, count: never }]}
          current={filters.neverContacted ? "never" : "all"}
          search={<UrlSearch label="Name, tax number, town" param="search" value={filters.search ?? ""} />}
          active={chips.length + (filters.tags?.length ?? 0)}
          filters={<>
            <CompanyFilterBar facets={facets} />
            <TagFilter activeTagName={filters.tags?.join(", ")} />
            <SavedViewsDropdown entityType="company" basePath="/companies" currentParams={serialized} views={savedViews} />
          </>}
        />
        <CompanyActiveFilters chips={chips} query={new URLSearchParams(serialized).toString()} />
        <Table
          label="Companies" nameLabel="Company" rows={companies} cols={filled} rowKey={(c) => c.id} name={(c) => c.name} href={(c) => `/companies/${c.id}`}
          phone={(c) => en(steps.get(c.id)?.title) ?? c.city ?? ""}
          empty={filtered ? <>No company matches. <Link href="/companies" className="btn-text">Clear the filters</Link></> : "No companies yet. The first one comes with a new opportunity, or press New company."}
        />
        <Pager page={page} size={PAGE_SIZE} total={total} href={(p) => `/companies?${new URLSearchParams({ ...serialized, page: String(p) })}`} />
      </Sheet>
    </>
  );
}
