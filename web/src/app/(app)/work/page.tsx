import k from "@/components/astryx/page.module.css";
import o from "@/components/opportunities/opportunities.module.css";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { Board } from "@/components/pipeline/Board";
import b from "@/components/pipeline/pipeline.module.css";
import { JobList } from "@/components/work/Jobs";
import { currentTenantId } from "@/lib/access/current";
import { works, type WorkRow } from "@/lib/work/read";
import { PLACES, PLACE_LABEL, type Place } from "@/lib/work/work";

/** Every job on one line, from the yes to the money. A station filters the list, a second tap clears it. */
export default async function WorkPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const tenantId = await currentTenantId();
  const { place: asked } = await searchParams;
  const now = new Date();
  const all = await works(tenantId, {}, now);
  const place = PLACES.find((p) => p === asked) ?? null;
  // Done for free asks for nothing more: it stands with the finished ones.
  const at = (w: WorkRow): Place => (w.finished && w.place !== "cancelled" ? "paid" : w.place);
  const stages = PLACES.map((p) => {
    const here = all.filter((w) => at(w) === p);
    return { key: p, label: PLACE_LABEL[p], count: here.length, value: here.reduce((n, w) => n + (w.net ?? 0), 0), tone: "accepted" as const, href: p === place ? "/work" : `/work?place=${p}` };
  });
  const toCome = all.filter((w) => !w.finished), priced = toCome.filter((w) => w.net).length;
  const open = all.filter((w) => !w.finished && (!place || at(w) === place)), over = all.filter((w) => w.finished && (!place || at(w) === place));

  return (
    <>
      <RefreshOnFocus />
      <PageHeader at="/work" />
      <Sheet pad>
      <div className={b.root}>
      <Board label="Open jobs" value={toCome.reduce((n, w) => n + (w.net ?? 0), 0)} note={`${toCome.length} ${toCome.length === 1 ? "job" : "jobs"}, ${priced} with a price`} stages={stages} current={place} />
      {all.length === 0 ? <p className={k.empty}>No jobs yet. The first one is made when you press “Accepted” on an opportunity.</p> : (
        <section className={o.card} aria-label="Jobs">
          {open.length > 0 ? <JobList rows={open} now={now} /> : place !== "paid" && <p className={o.sub}>{place ? "No job stands here." : "No open jobs."}</p>}
          {over.length > 0 && (place === "paid" ? <JobList rows={over} now={now} /> : <details className={o.before}><summary>Finished: {over.length}</summary><JobList rows={over} now={now} /></details>)}
          {place === "paid" && over.length === 0 && <p className={o.sub}>No job stands here.</p>}
        </section>
      )}
      </div>
      </Sheet>
    </>
  );
}
