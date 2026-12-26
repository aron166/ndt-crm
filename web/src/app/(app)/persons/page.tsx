import Link from "next/link";
import { getSavedViews } from "@/app/actions/saved-views";
import { CreatePersonButton } from "@/components/CreatePersonButton";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { Table, type Col } from "@/components/frame/Table";
import { Due } from "@/components/next-step/Due";
import { PhoneLink } from "@/components/PhoneLink";
import { QuietLink } from "@/components/QuietLink";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { TagFilter } from "@/components/tags/TagFilter";
import { UrlSearch } from "@/components/UrlSearch";
import { currentTenantId } from "@/lib/access/current";
import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { nextStepIn } from "@/lib/next-steps";
import { employerState } from "@/lib/persons/employer";
import { firstPhone } from "@/lib/phone";
import { familyFirst } from "@/lib/utils";
import { EmployerCell } from "./EmployerCell";

export const metadata = { title: "People" };

const PAGE_SIZE = 50;

export default async function PersonsPage({ searchParams }: { searchParams: Promise<{ search?: string; page?: string; tag?: string }> }) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const search = params.search?.trim() ?? "", tag = params.tag?.trim() ?? "";
  const asked = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.max(1, asked) : 1;

  const tagged = tag ? await db.tag.findFirst({
    where: { tenantId, name: { equals: tag, mode: "insensitive" } },
    include: { taggings: { where: { taggableType: "person" }, select: { taggableId: true } } },
  }) : null;
  const has = { contains: search, mode: "insensitive" as const };
  const where = {
    tenantId, deletedAt: null,
    ...(tag ? { id: { in: tagged?.taggings.map((t) => t.taggableId) ?? [] } } : {}),
    // Also by the company they work at, or used to.
    ...(search ? { OR: [{ firstName: has }, { lastName: has }, { email: has }, { phone: has }, { contacts: { some: { company: { name: has } } } }] } : {}),
  };

  const [found, total, savedViews] = await Promise.all([
    db.person.findMany({
      where, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      include: {
        // The whole history, not only the open one: "left, employer unknown" is not "never had one" (employerState). The order matters:
        // Postgres puts nulls last, and past 20 rows the employer of today would be cut off and read as a former one.
        contacts: { include: { company: { select: { id: true, name: true } } }, take: 20, orderBy: [{ endedAt: { sort: "desc", nulls: "first" } }, { startedAt: "desc" }] },
      },
    }),
    db.person.count({ where }),
    getSavedViews("person"),
  ]);
  const now = new Date();
  const steps = await nextStepIn(tenantId, "person", found.map((p) => p.id));
  const rows = found.map((p) => ({
    id: p.id, name: familyFirst(p) ?? "No name", work: employerState(p.contacts), step: steps.get(p.id),
    phone: firstPhone(p.phone, p.contacts.find((c) => !c.endedAt)?.phone) ?? p.phone, email: p.email,
  }));
  const current = { ...(search ? { search } : {}), ...(tag ? { tag } : {}) };
  const filtered = search !== "" || tag !== "";
  const role = (r: (typeof rows)[number]) => (r.work.kind === "current" ? r.work.role : null);

  const cols: Col<(typeof rows)[number]>[] = [
    { key: "work", label: "Company", width: 184, cell: (r) => <EmployerCell state={r.work} /> },
    { key: "step", label: "Next step", width: 214, drop: 2, cell: (r) => en(r.step?.title) },
    { key: "due", label: "Due", width: 112, cell: (r) => r.step && <Due at={r.step.due} now={now} /> },
    { key: "email", label: "Email", width: 204, drop: 1, cell: (r) => r.email && <QuietLink href={`mailto:${r.email}`}>{r.email}</QuietLink> },
    { key: "phone", label: "Phone", width: 148, phone: "act", cell: (r) => <PhoneLink phone={r.phone} name={r.name} /> },
  ];

  return (
    <>
      <PageHeader at="/persons" main={<CreatePersonButton />} />
      <Sheet>
        <FilterRow
          views={[{ key: "all", label: filtered ? "Found" : "All", href: "/persons", count: total }]} current="all"
          search={<UrlSearch label="Name, company, phone" param="search" value={search} />}
          active={tag ? 1 : 0}
          filters={<>
            <TagFilter activeTagName={tag || undefined} />
            <SavedViewsDropdown entityType="person" basePath="/persons" currentParams={current} views={savedViews} />
          </>}
        />
        <Table
          label="People" nameLabel="Person" rows={rows} cols={cols} rowKey={(r) => r.id} name={(r) => r.name} about={role} href={(r) => `/persons/${r.id}`}
          phone={(r) => [r.work.kind === "current" ? r.work.companyName : r.work.kind === "former" ? `Was at ${r.work.companyName}` : null, role(r)].filter(Boolean).join(", ") || r.phone || r.email || ""}
          empty={filtered ? <>Nobody matches. <Link href="/persons" className="btn-text">Clear the filters</Link></> : "Nobody here yet. People come with their opportunities, or press New person."}
        />
        <Pager page={page} size={PAGE_SIZE} total={total} href={(p) => `/persons?${new URLSearchParams({ ...current, page: String(p) })}`} />
      </Sheet>
    </>
  );
}
