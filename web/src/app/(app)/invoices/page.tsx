import Link from "next/link";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { UrlSearch } from "@/components/UrlSearch";
import { currentTenantId } from "@/lib/access/current";
import { OPEN_WORK, works } from "@/lib/work/read";
import { InvoicesBand } from "./InvoicesBand";
import { InvoiceTable } from "./InvoiceTable";
import { JobsToBill } from "./JobsToBill";
import { loadInvoices, PAGE_SIZE } from "./load";
import s from "./invoices.module.css";

export const metadata = { title: "Finance" };

/** What there is to invoice and what we wait for, from the jobs, and every invoice brought in from before. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ year?: string; search?: string; page?: string }> }) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const now = new Date();
  const year = /^\d{4}$/.test(params.year ?? "") ? Number(params.year) : null, search = params.search?.trim() ?? "";
  const asked = Number.parseInt(params.page ?? "1", 10), page = Number.isFinite(asked) ? Math.max(1, asked) : 1;
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000);
  const [jobs, over, list] = await Promise.all([works(tenantId, OPEN_WORK, now), works(tenantId, { paidAt: { gte: yearAgo } }, now), loadInvoices(tenantId, { year, search, page })]);
  const toInvoice = jobs.filter((w) => w.place === "done"), waiting = jobs.filter((w) => w.place === "invoiced"), paid = over.filter((w) => w.place === "paid");
  const href = (to: { year?: number | null; page?: number }) => {
    const q = new URLSearchParams({ ...(to.year ? { year: String(to.year) } : {}), ...(search ? { search } : {}), ...(to.page && to.page > 1 ? { page: String(to.page) } : {}) }).toString();
    return q ? `/invoices?${q}` : "/invoices";
  };

  return (
    <>
      <PageHeader at="/invoices" />
      <Sheet>
        <InvoicesBand toInvoice={toInvoice} waiting={waiting} paid={paid} issued={list.any ? { count: list.total, sum: list.sum } : null} now={now} />
        <JobsToBill id="to-invoice" title="To invoice" rows={toInvoice} now={now} />
        <JobsToBill id="waiting" title="Waiting for payment" head={toInvoice.length === 0} rows={waiting} now={now} />
        <JobsToBill id="paid" title="Paid in the last year" head={toInvoice.length + waiting.length === 0} rows={paid} now={now} over />
        {list.any ? (
          <>
            <FilterRow
              label="Year" current={year ? String(year) : "all"} search={<UrlSearch label="Company" param="search" value={search} />}
              views={[{ key: "all", label: "All invoices", href: href({}), count: list.all }, ...list.years.map((y) => ({ key: String(y.year), label: String(y.year), href: href({ year: y.year }), count: y.count }))]}
            />
            <InvoiceTable rows={list.rows} empty={<>No invoice matches. <Link href="/invoices" className="btn-text">Clear the filters</Link></>} />
            <Pager page={page} size={PAGE_SIZE} total={list.total} href={(p) => href({ year, page: p })} />
          </>
        ) : toInvoice.length + waiting.length + paid.length > 0 ? null : (
          <div className={s.empty}>
            <p>A job comes here when it is done, and leaves when its invoice is paid.</p>
            <Link href="/work" className="btn">Open the jobs</Link>
          </div>
        )}
      </Sheet>
    </>
  );
}
