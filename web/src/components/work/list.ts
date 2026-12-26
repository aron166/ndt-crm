import { dayOf, isDayKey, type DayKey } from "@/components/pipeline/week";
import { topicOf } from "@/lib/opportunities/title";
import type { WorkRow } from "@/lib/work/read";
import { isOwed, PLACES, WORK_KIND_LABEL, type Place } from "@/lib/work/work";

// PURE: which jobs the list shows. The address is the only state.

export const JOB_SHOWS = ["open", "finished", "all"] as const;
export type JobShow = (typeof JOB_SHOWS)[number];
/** Where an open job stands, by what has to happen with it. */
export const OPEN_PLACES = PLACES.filter((p) => p !== "paid");
export type OpenPlace = Exclude<Place, "paid" | "cancelled">;
export const OPEN_PLACE_LABEL: Record<OpenPlace, string> = { todo: "To do", booked: "Booked", done: "To invoice", invoiced: "To collect" };

export interface JobQuery { show: JobShow; place: OpenPlace | null; day: DayKey | null; owner: string | null; q: string }

export function parseJobs(raw: Record<string, string | undefined>): JobQuery {
  const place = OPEN_PLACES.find((p) => p === raw.place) as OpenPlace | undefined;
  // ?place=paid is the address from before the finished ones were a view.
  const show = JOB_SHOWS.find((s) => s === raw.show) ?? (raw.place === "paid" ? "finished" : "open");
  return { show, place: show === "open" ? place ?? null : null, day: show === "open" && isDayKey(raw.day) ? raw.day : null, owner: raw.owner?.trim() || null, q: raw.q?.trim() ?? "" };
}

export function jobsHref(t: JobQuery, change: Partial<JobQuery> = {}): string {
  const n = { ...t, ...change }, q = new URLSearchParams();
  if (n.show !== "open") q.set("show", n.show);
  if (n.place) q.set("place", n.place);
  if (n.day) q.set("day", n.day);
  if (n.owner) q.set("owner", n.owner);
  if (n.q) q.set("q", n.q);
  return q.size ? `/work?${q}` : "/work";
}

/** What a job is about, when its name says more than its kind. */
export const jobTopic = (w: Pick<WorkRow, "title" | "kind">): string | null => {
  const topic = topicOf(w.title);
  return topic?.toLowerCase() === WORK_KIND_LABEL[w.kind].toLowerCase() ? null : topic;
};

/** The stage of the band it counts in: a bill that is out waits for its money, whatever the work still needs. */
export const stageOf = (w: WorkRow): Place => (!w.finished && isOwed(w) ? "invoiced" : w.place);
/** The stage in the width of a column: "Out", "Booked, paid". The whole words are its title. */
export const stageWord = (w: WorkRow): string => (!w.finished && isOwed(w) ? OPEN_PLACE_LABEL.invoiced : w.label.replace(" with the customer", "").replace(", already ", ", "));

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function jobsIn(rows: WorkRow[], t: JobQuery, now: Date): WorkRow[] {
  const words = fold(t.q).split(/\s+/).filter(Boolean);
  return rows.filter((w) => {
    if (t.show !== "all" && w.finished !== (t.show === "finished")) return false;
    if (t.place && stageOf(w) !== t.place) return false;
    if (t.day && dayOf(w.due, now) !== t.day) return false;
    if (t.owner && String(w.ownerId ?? "none") !== t.owner) return false;
    const text = fold([w.customer, w.person, w.title, WORK_KIND_LABEL[w.kind], w.step, w.label, stageWord(w)].filter(Boolean).join(" "));
    return words.every((x) => text.includes(x));
  });
}
