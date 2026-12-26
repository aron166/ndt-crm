import { db } from "@/lib/db";
import { familyFirst } from "@/lib/utils";
import Link from "next/link";
import { PersonsSearch } from "./PersonsSearch";
import { CreatePersonButton } from "@/components/CreatePersonButton";
import { TagFilter } from "@/components/tags/TagFilter";
import { SavedViewsDropdown } from "@/components/SavedViewsDropdown";
import { getSavedViews } from "@/app/actions/saved-views";
import { employerState } from "@/lib/persons/employer";
import { MoreFilters } from "@/components/MoreFilters";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import k from "@/components/astryx/page.module.css";
import s from "./persons.module.css";
import { currentTenantId } from "@/lib/access/current";
import { nextStepIn } from "@/lib/next-steps";
import { StepCell } from "@/components/next-step/StepCell";

const PAGE_SIZE = 30;

interface SearchParams {
  search?: string;
  page?: string;
  tag?: string;
}

export default async function PersonsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const page = Math.max(1, parseInt(params.page ?? "1", 10));
  const tagName = params.tag?.trim() ?? "";

  let tagFilterIds: number[] | undefined;
  if (tagName) {
    const tag = await db.tag.findFirst({
      where: { tenantId, name: { equals: tagName, mode: "insensitive" } },
      include: { taggings: { where: { taggableType: "person" }, select: { taggableId: true } } },
    });
    tagFilterIds = tag?.taggings.map((t) => t.taggableId) ?? [];
  }

  const where = {
    tenantId,
    deletedAt: null,
    ...(tagFilterIds !== undefined ? { id: { in: tagFilterIds } } : {}),
    ...(search
      ? {
          OR: [
            { firstName: { contains: search, mode: "insensitive" as const } },
            { lastName:  { contains: search, mode: "insensitive" as const } },
            { email:     { contains: search, mode: "insensitive" as const } },
            { phone:     { contains: search, mode: "insensitive" as const } },
            // Find the person by the company they work at, or used to.
            { contacts: { some: { company: { name: { contains: search, mode: "insensitive" as const } } } } },
          ],
        }
      : {}),
  };

  const [persons, total, savedViews] = await Promise.all([
    db.person.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        contacts: {
          // Not scoped to the open contact any more: we need the whole history
          // to tell "left, unknown employer" apart from "never had one" (see
          // employerState). take: 20 + this orderBy bound it - a person has a
          // handful of jobs, not hundreds.
          include: { company: { select: { id: true, name: true } } },
          take: 20,
          // nulls "first" is load-bearing, not cosmetic: `endedAt: "asc"` alone puts
          // NULLs (the OPEN contact) LAST in Postgres, so a person with more than
          // `take` rows would have their current employer cut off and read as
          // "former". Open contacts first, then most recently ended.
          orderBy: [{ endedAt: { sort: "desc", nulls: "first" } }, { startedAt: "desc" }],
        },
      },
    }),
    db.person.count({ where }),
    getSavedViews("person"),
  ]);

  const now = new Date();
  const steps = await nextStepIn(tenantId, "person", persons.map((p) => p.id));
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <>
      <PageHeader at="/persons" facts={`${total.toLocaleString("en-GB")} ${total === 1 ? "person" : "people"}`} main={<CreatePersonButton />} />
      <Sheet pad>
      <div className={k.tools}>
            <PersonsSearch search={search} />
            {/* An active tag stays in sight with its remove button: a short list must never look like the full one. */}
            {tagName && <TagFilter activeTagName={tagName} />}
            <MoreFilters active={0}>
              {!tagName && <TagFilter />}
              <SavedViewsDropdown
                entityType="person"
                basePath="/persons"
                currentParams={{
                  ...(search   ? { search }        : {}),
                  ...(tagName  ? { tag: tagName }  : {}),
                }}
                views={savedViews}
              />
            </MoreFilters>
      </div>

      {/* Table */}
      <div className={`${k.tableWrap} ${s.list}`}>
        <table className={k.table}>
          <thead>
            <tr>
              {["", "Person", "Employer", "Next step", "Phone"].map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {persons.length === 0 && (
              <tr>
                <td colSpan={5}>
                  <div className={k.empty} style={{ alignItems: "center" }}>
                    <span>No results</span>
                    {search && <Link href="/persons" className={k.link}>Clear filter</Link>}
                  </div>
                </td>
              </tr>
            )}
            {persons.map((p) => {
              const state = employerState(p.contacts);
              const initials = [p.lastName?.[0], p.firstName?.[0]].filter(Boolean).join("").toUpperCase() || "?";
              return (
                <tr key={p.id} className={s.row}>
                  {/* Avatar */}
                  <td>
                    <Link href={`/persons/${p.id}`} tabIndex={-1} aria-hidden="true">
                      <div className={s.avatar}>
                        {initials}
                      </div>
                    </Link>
                  </td>

                  {/* Name + role */}
                  <td>
                    <span className={k.nameLine}>
                      <Link href={`/persons/${p.id}`} className={s.name}>
                        {familyFirst(p) ?? "-"}
                      </Link>
                      {state.kind === "current" && state.role && (
                        <span className={k.muted}>{state.role}</span>
                      )}
                    </span>
                  </td>

                  {/* Current company */}
                  <td>
                    {state.kind === "current" && (
                      <Link href={`/companies/${state.companyId}`} className={s.secLink}>
                        {state.companyName}
                      </Link>
                    )}
                    {state.kind === "former" && (
                      <span className={k.muted}>
                        Was: <Link href={`/companies/${state.companyId}`} className={s.secLink}>{state.companyName}</Link>
                      </span>
                    )}
                    {state.kind === "unknown" && (
                      <span className={k.muted}>Employer unknown</span>
                    )}
                  </td>

                  <td><StepCell step={steps.get(p.id)} now={now} /></td>

                  {/* Phone, clickable */}
                  <td className={s.nowrap}>
                    {p.phone ? (
                      <a href={`tel:${p.phone}`} className={s.secLink}>
                        {p.phone}
                      </a>
                    ) : (
                      <span className={k.muted}>-</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className={k.pager}>
          <span className={`${k.muted} ${k.num}`}>{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} / {total.toLocaleString("en-GB")}</span>
          <div style={{ display: "flex", gap: 8 }}>
            {page > 1 && (
              <Link href={`/persons?search=${search}&page=${page - 1}`} className={k.btn}>
                ← Previous
              </Link>
            )}
            {page < totalPages && (
              <Link href={`/persons?search=${search}&page=${page + 1}`} className={k.btn}>
                Next →
              </Link>
            )}
          </div>
        </div>
      )}
      </Sheet>
    </>
  );
}
