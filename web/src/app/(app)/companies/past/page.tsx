import Link from "next/link";
import { PageHeader } from "@/components/frame/PageHeader";
import { Seg } from "@/components/frame/Seg";
import { Sheet } from "@/components/frame/Sheet";
import k from "@/components/astryx/page.module.css";
import s from "../../_today/today.module.css";
import { PastCallList } from "./PastCallList";
import { groupToShow, PAST_GROUPS } from "./past";
import { getPastCustomers } from "./queries";

const PAGE_SIZE = 30;

/** Régi ügyfelek: companies we have already invoiced, the warmest call list there is. All copy is PROPOSAL. */
export default async function PastCustomersPage({ searchParams }: { searchParams: Promise<{ page?: string; group?: string }> }) {
  const params = await searchParams;
  const all = await getPastCustomers(new Date());
  const group = groupToShow(all, params.group);
  const inGroup = all.filter((r) => r.group === group.key);
  const pages = Math.max(1, Math.ceil(inGroup.length / PAGE_SIZE));
  const asked = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(asked) ? Math.min(Math.max(1, asked), pages) : 1;
  const rows = inGroup.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const newest = all.reduce((y, r) => Math.max(y, r.lastYear ?? 0), 0);
  const withPhone = inGroup.filter((r) => r.phone).length;
  const href = (key: string, p = 1) => `/companies/past?group=${key}${p > 1 ? `&page=${p}` : ""}`;

  return (
    <>
      <PageHeader at="/companies/past" facts={inGroup.length > 0 ? `${inGroup.length} ${inGroup.length === 1 ? "company" : "companies"}, ${withPhone} with a phone number` : undefined} />
      <Sheet pad>
      <div className={s.page}>
      <div className={k.tools}>
          <Seg
            label="Customer group" current={group.key}
            items={PAST_GROUPS.map((g) => ({ key: g.key, label: `${g.label} · ${all.filter((r) => r.group === g.key).length}`, href: href(g.key) }))}
          />
      </div>
      {newest > 0 && (
        <p className={s.note}>
          Year of the latest invoice in the CRM: {newest}. Names and phone numbers may have changed since.
        </p>
      )}
      {rows.length === 0 ? (
        <div className={s.empty}>
          <span>{all.length === 0 ? "Nobody has paid yet. A company comes here after its first paid job." : "No past customers in this group."}</span>
          <Link href="/companies" className={s.link}>All companies</Link>
        </div>
      ) : (
        <PastCallList rows={rows} />
      )}
      {pages > 1 && (
        <nav className={k.pager} aria-label="Pages">
          {page > 1 ? <Link href={href(group.key, page - 1)} className={s.link}>Previous</Link> : <span />}
          <span className={s.muted}>{page}. page of {pages}</span>
          {page < pages ? <Link href={href(group.key, page + 1)} className={s.link}>Next</Link> : <span />}
        </nav>
      )}
      </div>
      </Sheet>
    </>
  );
}
