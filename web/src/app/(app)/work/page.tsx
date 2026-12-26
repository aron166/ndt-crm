import type { Metadata } from "next";
import Link from "next/link";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { AddressFilters } from "@/components/pipeline/AddressFilters";
import { JobBand } from "@/components/work/JobBand";
import { JobTable } from "@/components/work/JobTable";
import { JOB_SHOWS, jobsHref, jobsIn, parseJobs, type JobShow } from "@/components/work/list";
import { currentTenantId } from "@/lib/access/current";
import { works } from "@/lib/work/read";

export const metadata: Metadata = { title: "Work" };

const SHOW_LABEL: Record<JobShow, string> = { open: "Open", finished: "Finished", all: "All" };

/** Every job, from the yes to the money. A stage or a day of the band filters the list, a second tap clears it. */
export default async function WorkPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const tenantId = await currentTenantId();
  const query = parseJobs(await searchParams), now = new Date();
  const all = await works(tenantId, {}, now), rows = jobsIn(all, query, now);
  const owners = [...new Map(all.filter((w) => w.ownerId != null).map((w) => [String(w.ownerId), w.owner ?? ""]))].sort((a, b) => a[1].localeCompare(b[1], "hu"));
  // The number of the open view is the length of the list; another view starts without a stage and a day, and says what it then shows.
  const fresh = (show: JobShow) => ({ show, place: null, day: null });

  return (
    <>
      <RefreshOnFocus />
      <PageHeader at="/work" />
      <Sheet>
        <JobBand rows={all} query={query} now={now} />
        <AddressFilters
          path="/work" params={Object.fromEntries(new URL(jobsHref(query), "http://x").searchParams)} current={query.show} search="Customer, job"
          views={JOB_SHOWS.map((k) => ({ key: k, label: SHOW_LABEL[k], count: k === query.show ? rows.length : jobsIn(all, { ...query, ...fresh(k) }, now).length, href: jobsHref(query, fresh(k)) }))}
          picks={[{ key: "owner", label: "Owner", value: query.owner ?? "", options: [...owners.map(([value, label]) => ({ value, label })), { value: "none", label: "No owner" }] }]}
        />
        <JobTable rows={rows} now={now} over={query.show === "finished"} empty={
          all.length === 0 ? "No jobs yet. The first one is made when you press “Accepted” on an opportunity."
          : jobsHref(query) === "/work" ? "No open jobs."
          : <>No job matches. <Link href="/work" className="btn-text">Clear the filters</Link></>
        } />
      </Sheet>
    </>
  );
}
