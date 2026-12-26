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
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { TagFilter } from "@/components/tags/TagFilter";
import { UrlSearch } from "@/components/UrlSearch";
import { currentTenantId } from "@/lib/access/current";
import { parseCompanyFilters, serializeCompanyFilters, type CompanyFilters } from "@/lib/companies/filters";
import { resolveCompanyWhere } from "@/lib/companies/resolve";
import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { dueLabel } from "@/lib/due";
import { formatRelativeTime } from "@/lib/utils";
import { CompanyActiveFilters } from "./CompanyActiveFilters";
import { CompanyFilterBar } from "./CompanyFilterBar";
import { activeChips } from "./filter-groups";
import { loadFacets } from "./facets";
import { lastContacts } from "./last-contact";
import { companySteps } from "./load-steps";
import { stateOf } from "./states";
import { StepBand } from "./StepBand";
import { StepDue } from "./StepDue";
import { planOf, stepKey, type StepKey } from "./steps";

export const metadata = { title: "Companies" };

const PAGE_SIZE = 50;
const address = (f: CompanyFilters, step: StepKey | null) => `/companies?${new URLSearchParams({ ...serializeCompanyFilters(f), ...(step && { step }) })}`;

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const asked = Number.parseInt([params.page].flat()[0] ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.max(1, asked) : 1;
  const filters = parseCompanyFilters(params), step = stepKey([params.step].flat()[0]);
  const everyone = { ...filters, neverContacted: false }, neverCalled = { ...filters, neverContacted: true };
  const [whereAll, whereNever] = await Promise.all([everyone, neverCalled].map((f) => resolveCompanyWhere(f, tenantId)));

  // ponytail: the ids of every company that fits, and the steps of all of them, so each number of the band is exactly its list. Right for thousands.
  const now = new Date();
  const [every, neverRows, savedViews, facets] = await Promise.all([
    db.company.findMany({ where: whereAll, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    db.company.findMany({ where: whereNever, select: { id: true } }),
    getSavedViews("company"),
    loadFacets(tenantId),
  ]);
  const never = new Set(neverRows.map((c) => c.id)), all = every.map((c) => c.id);
  const steps = await companySteps(tenantId, all, now);
  const plan = (only: boolean) => planOf(only ? all.filter((id) => never.has(id)) : all, steps, now, step);
  const [ofAll, ofNever] = [plan(false), plan(true)], shown = filters.neverContacted ? ofNever : ofAll;
  const total = shown.ids.length, ids = shown.ids.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const [rows, last] = await Promise.all([db.company.findMany({ where: { tenantId, id: { in: ids } } }), lastContacts(tenantId, ids)]);
  const companies = ids.flatMap((id) => rows.find((c) => c.id === id) ?? []);
  const oldest = every.find((c) => c.id === shown.oldest);
  const chips = activeChips(filters, facets), serialized = serializeCompanyFilters(filters);
  const filtered = step != null || Object.keys(serialized).length > 0, current = { ...serialized, ...(step && { step }) };

  const cols: Col<Company>[] = [
    { key: "step", label: "Next step", width: 204, cell: (c) => en(steps.get(c.id)?.title) },
    { key: "due", label: "Due", width: 124, phone: "value", cell: (c) => { const next = steps.get(c.id); return next && <StepDue step={next} now={now} />; } },
    { key: "state", label: "State", width: 120, phone: "state", cell: (c) => { const at = stateOf(c.pipelineStatus); return at && <Mark tone={at.tone}>{at.label}</Mark>; } },
    { key: "last", label: "Last contact", width: 112, drop: 2, cell: (c) => { const at = last.get(c.id); return at && formatRelativeTime(at); } },
    { key: "town", label: "Town", width: 116, cell: (c) => c.city },
    { key: "county", label: "County", width: 168, drop: 3, cell: (c) => c.county },
    { key: "tax", label: "Tax number", width: 120, drop: 1, cell: (c) => c.vatNumber },
  ];
  // A column nobody on this page fills is not there.
  const filled = cols.filter((col) => companies.some((c) => col.cell(c)));

  return (
    <>
      <PageHeader at="/companies" main={<CreateCompanyButton />} />
      <Sheet>
        {(filtered || every.length > 0) && <StepBand
          counts={shown.counts} current={step} href={(k) => address(filters, k)}
          oldest={oldest ? `${oldest.name} ${dueLabel(steps.get(oldest.id)!.due, now).text}` : null}
        />}
        <FilterRow
          views={[{ key: "all", label: "All", href: address(everyone, step), count: ofAll.ids.length }, { key: "never", label: "Never contacted", href: address(neverCalled, step), count: ofNever.ids.length }]}
          current={filters.neverContacted ? "never" : "all"}
          search={<UrlSearch label="Name, tax number, town" param="search" value={filters.search ?? ""} />}
          active={chips.length + (filters.tags?.length ?? 0)}
          filters={<>
            <CompanyFilterBar facets={facets} />
            <TagFilter activeTagName={filters.tags?.join(", ")} />
            <SavedViewsDropdown entityType="company" basePath="/companies" currentParams={serialized} views={savedViews} />
          </>}
        />
        <CompanyActiveFilters chips={chips} query={new URLSearchParams(current).toString()} />
        <Table
          label="Companies" nameLabel="Company" rows={companies} cols={filled} rowKey={(c) => c.id} name={(c) => c.name} href={(c) => `/companies/${c.id}`}
          phone={(c) => en(steps.get(c.id)?.title) ?? c.city ?? ""}
          empty={filtered ? <>No company matches. <Link href="/companies" className="btn-text">Clear the filters</Link></> : "No companies yet. The first one comes with a new opportunity, or press New company."}
        />
        <Pager page={page} size={PAGE_SIZE} total={total} href={(p) => `/companies?${new URLSearchParams({ ...current, page: String(p) })}`} />
      </Sheet>
    </>
  );
}
