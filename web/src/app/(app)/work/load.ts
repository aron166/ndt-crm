import { Prisma } from "@prisma/client";
import { jobsIn, type JobQuery, type JobShow } from "@/components/work/list";
import { db } from "@/lib/db";
import { pageParts } from "@/lib/page-parts";
import { ownerId } from "@/lib/whose";
import { FINISHED_WORK, OPEN_WORK, works, worksById, type WorkRow } from "@/lib/work/read";

export const PAGE_SIZE = 100;

/** The list of jobs: every open one, and one page of what is finished. That only grows, so the database counts it and cuts the page; only a search reads it, because a word may stand in anything a row says. */
export async function loadJobs(tenantId: number, query: JobQuery, page: number, now: Date) {
  const whose = ownerId(query.owner), theirs = { tenantId, ...FINISHED_WORK, assignedToId: whose };
  const [open, found, any, owners] = await Promise.all([
    works(tenantId, OPEN_WORK, now),
    query.q ? works(tenantId, FINISHED_WORK, now).then((rows) => jobsIn(rows, { ...query, show: "finished", place: null, day: null }, now)) : db.work.count({ where: theirs }),
    db.work.findFirst({ where: { tenantId }, select: { id: true } }),
    db.user.findMany({ where: { assignedWorks: { some: { tenantId } } }, select: { id: true, name: true } }),
  ]);
  const finished = typeof found === "number" ? found : found.length;
  /** What a view holds once it is opened: without a stage and a day. */
  const fresh = jobsIn(open, { ...query, show: "open", place: null, day: null }, now);
  const counts: Record<JobShow, number> = { open: fresh.length, finished, all: fresh.length + finished };

  let rows: WorkRow[], cut = { page: 1, total: 0 };
  if (query.show === "open") rows = jobsIn(open, query, now);
  else {
    const { parts: [live, past], ...at } = pageParts(page, PAGE_SIZE, [query.show === "all" ? fresh.length : 0, finished]);
    cut = at;
    rows = [...fresh.slice(live.skip, live.skip + live.take), ...(typeof found === "number" ? await finishedPage(tenantId, whose, past, now) : found.slice(past.skip, past.skip + past.take))];
  }
  return {
    open, rows, counts: query.show === "open" ? { ...counts, open: rows.length } : counts, ...cut, any: any !== null,
    owners: owners.map((u) => ({ value: String(u.id), label: u.name })).sort((a, b) => a.label.localeCompare(b.label, "hu")),
  };
}

/** By the day it ended, the last one first. That day is one of three, which only SQL can order by. */
async function finishedPage(tenantId: number, whose: number | null | undefined, { skip, take }: { skip: number; take: number }, now: Date): Promise<WorkRow[]> {
  if (take === 0) return [];
  const owner = whose === undefined ? Prisma.empty : whose === null ? Prisma.sql`AND "assigned_to_id" IS NULL` : Prisma.sql`AND "assigned_to_id" = ${whose}`;
  const ids = await db.$queryRaw<{ id: number }[]>`
    SELECT "id" FROM "works" WHERE "tenant_id" = ${tenantId} AND "next_due" IS NULL ${owner}
    ORDER BY COALESCE("cancelled_at", "paid_at", "done_at") DESC NULLS LAST, "id" DESC LIMIT ${take} OFFSET ${skip}`;
  return worksById(tenantId, ids.map((r) => r.id), now);
}
