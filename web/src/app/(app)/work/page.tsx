import type { Metadata } from "next";
import Link from "next/link";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { AddressFilters } from "@/components/pipeline/AddressFilters";
import { JobBand } from "@/components/work/JobBand";
import { JobTable } from "@/components/work/JobTable";
import { JOB_SHOWS, jobsHref, parseJobs, type JobShow } from "@/components/work/list";
import { currentTenantId } from "@/lib/access/current";
import { loadJobs, PAGE_SIZE } from "./load";

export const metadata: Metadata = { title: "Work" };

const SHOW_LABEL: Record<JobShow, string> = { open: "Open", finished: "Finished", all: "All" };

/** Every job, from the yes to the money. A stage or a day of the band filters the list, a second tap clears it. */
export default async function WorkPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const tenantId = await currentTenantId();
  const raw = await searchParams, query = parseJobs(raw), now = new Date(), asked = Number.parseInt(raw.page ?? "1", 10);
  const list = await loadJobs(tenantId, query, Number.isFinite(asked) ? Math.max(1, asked) : 1, now);
  const address = (page: number) => { const to = jobsHref(query); return page > 1 ? `${to}${to.includes("?") ? "&" : "?"}page=${page}` : to; };

  return (
    <>
      <RefreshOnFocus />
      <PageHeader at="/work" />
      <Sheet>
        <JobBand rows={list.open} query={query} now={now} />
        <AddressFilters
          path="/work" params={Object.fromEntries(new URL(jobsHref(query), "http://x").searchParams)} current={query.show} search="Customer, job"
          views={JOB_SHOWS.map((k) => ({ key: k, label: SHOW_LABEL[k], count: list.counts[k], href: jobsHref(query, { show: k, place: null, day: null }) }))}
          picks={[{ key: "owner", label: "Owner", value: query.owner ?? "", options: [...list.owners, { value: "none", label: "No owner" }] }]}
        />
        <JobTable rows={list.rows} now={now} over={query.show === "finished"} empty={
          !list.any ? "No jobs yet. The first one is made when you press “Accepted” on an opportunity."
          : jobsHref(query) === "/work" ? "No open jobs."
          : <>No job matches. <Link href="/work" className="btn-text">Clear the filters</Link></>
        } />
        <Pager page={list.page} size={PAGE_SIZE} total={list.total} href={address} />
      </Sheet>
    </>
  );
}
