import { StageBand } from "@/components/pipeline/StageBand";
import { weekOf } from "@/components/pipeline/week";
import type { WorkRow } from "@/lib/work/read";
import { jobsHref, jobsIn, OPEN_PLACE_LABEL, OPEN_PLACES, stageOf, type JobQuery, type OpenPlace } from "./list";

const worth = (rows: WorkRow[]) => rows.reduce((n, w) => n + (w.net ?? 0), 0);

/** The money in open jobs, net: to do, booked, to invoice, to collect, and what falls on which day. Every number is what the list shows after a tap on it. */
export function JobBand({ rows, query, now }: { rows: WorkRow[]; query: JobQuery; now: Date }) {
  const own = { ...query, show: "open" as const };
  const scope = jobsIn(rows, { ...own, place: null }, now), priced = scope.filter((w) => w.net != null).length;
  return (
    <StageBand
      label="Open jobs" value={worth(scope)} note={`net, ${priced === scope.length ? `${scope.length} ${scope.length === 1 ? "job" : "jobs"}` : `${priced} of ${scope.length} have a price`}`}
      stage={query.place} day={query.day}
      stages={(OPEN_PLACES as OpenPlace[]).map((p) => {
        const here = scope.filter((w) => stageOf(w) === p);
        return { key: p, label: OPEN_PLACE_LABEL[p], count: here.length, value: worth(here), tone: p, href: jobsHref(own, { place: p === query.place ? null : p }) };
      })}
      days={weekOf(jobsIn(rows, { ...own, day: null }, now).map((w) => w.due), now).map((d) => ({ ...d, href: jobsHref(own, { day: d.key === query.day ? null : d.key }) }))}
    />
  );
}
