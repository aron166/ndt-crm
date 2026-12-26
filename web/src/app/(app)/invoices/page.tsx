import Link from "next/link";
import { Empty } from "@/components/frame/Empty";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { UrlSearch } from "@/components/UrlSearch";
import { currentTenantId } from "@/lib/access/current";
import { InvoicesBand } from "./InvoicesBand";
import { InvoiceTable } from "./InvoiceTable";
import { JobsToBill } from "./JobsToBill";
import { loadInvoices, loadJobMoney, PAGE_SIZE, PAID_SIZE } from "./load";
import { sumOf } from "./sums";

export const metadata = { title: "Finance" };

/** What there is to invoice and what we wait for, from the jobs, and every invoice brought in from before. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<"year" | "search" | "page" | "paid", string | undefined>> }) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const now = new Date();
  const year = /^\d{4}$/.test(params.year ?? "") ? Number(params.year) : null, search = params.search?.trim() ?? "";
  const numberOf = (raw: string | undefined) => { const n = Number.parseInt(raw ?? "1", 10); return Number.isFinite(n) ? Math.max(1, n) : 1; };
  const page = numberOf(params.page);
  const [{ toCollect, late, toInvoice, paid }, list] = await Promise.all([loadJobMoney(tenantId, now, numberOf(params.paid)), loadInvoices(tenantId, { year, search, page })]);
  const href = (to: { year?: number | null; page?: number; paid?: number }) => {
    const q = new URLSearchParams({ ...(to.year ? { year: String(to.year) } : {}), ...(search ? { search } : {}), ...(to.page && to.page > 1 ? { page: String(to.page) } : {}), ...(to.paid && to.paid > 1 ? { paid: String(to.paid) } : {}) }).toString();
    return q ? `/invoices?${q}` : "/invoices";
  };

  return (
    <>
      <PageHeader at="/invoices" />
      <Sheet>
        <InvoicesBand toCollect={sumOf(toCollect)} late={late} toInvoice={sumOf(toInvoice)} paid={paid.sum} issued={list.any ? { count: list.total, sum: list.sum } : null} />
        <JobsToBill group="to-collect" rows={toCollect} now={now} />
        <JobsToBill group="to-invoice" head={toCollect.length === 0} rows={toInvoice} now={now} />
        <JobsToBill group="paid" rows={paid.rows} count={paid.sum.count} now={now} foot={<Pager page={paid.page} size={PAID_SIZE} total={paid.sum.count} href={(p) => `${href({ year, page, paid: p })}#paid`} />} />
        {list.any ? (
          <div id="issued">
            <FilterRow
              label="Year" current={year ? String(year) : "all"} search={<UrlSearch label="Company" param="search" value={search} />}
              views={[{ key: "all", label: "All invoices", href: href({}), count: list.all }, ...list.years.map((y) => ({ key: String(y.year), label: String(y.year), href: href({ year: y.year }), count: y.count }))]}
            />
            <InvoiceTable rows={list.rows} empty={<>No invoice matches. <Link href="/invoices" className="btn-text">Clear the filters</Link></>} />
            <Pager page={page} size={PAGE_SIZE} total={list.total} href={(p) => href({ year, page: p })} />
          </div>
        ) : toInvoice.length + toCollect.length + paid.sum.count > 0 ? null : (
          <Empty action={<Link href="/work" className="btn">Open the jobs</Link>}>A job comes here when its invoice is due, and leaves when it is paid.</Empty>
        )}
      </Sheet>
    </>
  );
}
