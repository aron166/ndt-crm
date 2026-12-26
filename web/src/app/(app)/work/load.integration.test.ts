// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseJobs } from "@/components/work/list";

/** The list of jobs on a real database. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const now = new Date("2026-12-26T10:00:00Z"), at = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe.skipIf(!enabled)("the list of jobs (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"], load: (typeof import("./load"))["loadJobs"], tenantId: number, other: number, me: number;
  const list = (raw: Record<string, string> = {}, page = 1) => load(tenantId, parseJobs(raw), page, now);

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ loadJobs: load } = await import("./load"));
    const mark = Date.now(), business = async (x: string) => (await db.tenant.create({ data: { name: `IT Jobs ${x}`, slug: `it-jobs-${x}-${mark}` } })).id;
    tenantId = await business("a"); other = await business("b");
    me = (await db.user.create({ data: { name: "IT Owner", email: `it-jobs-${mark}@x.test`, passwordHash: "x", tenantId } })).id;
    const fill = async (tenant: number, jobs: object[]) => {
      const { id: leadId } = await db.lead.create({ data: { tenantId: tenant, source: "phone", channel: "phone", status: "won", outcome: "won" } });
      await db.work.createMany({ data: jobs.map((o) => ({ tenantId: tenant, leadId, title: "IT", kind: "service", acceptedAt: at(-900), acceptedVia: "before", ...o })) });
    };
    await fill(tenantId, [
      { title: "IT Pincefal", nextDue: at(-1) }, { nextDue: at(1) }, { nextDue: at(20), invoicedAt: at(-9), paymentDue: at(-2) },
      ...Array.from({ length: 620 }, (_, i) => ({ title: i === 610 ? "IT Hídpillér" : "IT", netAmount: 1, doneAt: at(-800), invoicedAt: at(-800), paidAt: at(-i - 1), assignedToId: i < 3 ? me : null })),
      { cancelledAt: at(-0.5), cancelReason: "IT" },
    ]);
    await fill(other, [{ nextDue: at(-1) }, { doneAt: at(-1), paidAt: at(-1) }]);
  });
  afterAll(async () => { await db?.work.deleteMany({ where: { tenantId: { in: [tenantId, other] } } }); await db?.$disconnect(); });

  it("open: every one by its date, a late bill on its payment day, and the counts of the other views", async () => {
    const { rows, counts, total, any, owners } = await list();
    expect(rows.map((w) => w.step)).toEqual(["Check the payment", "Book a time", "Book a time"]);
    expect({ counts, total, any, owners }).toEqual({ counts: { open: 3, finished: 621, all: 624 }, total: 0, any: true, owners: [{ value: String(me), label: "IT Owner" }] });
    expect((await list({ place: "invoiced" })).counts).toMatchObject({ open: 1, finished: 621 });
  });
  it("finished: all of them, page by page, the last one to end first", async () => {
    const first = await list({ show: "finished" }), last = await list({ show: "finished" }, 99);
    expect([first.rows.length, first.rows[0].place, first.rows[1].endedAt, first.total]).toEqual([100, "cancelled", at(-1), 621]);
    expect([last.page, last.rows.length, last.rows.at(-1)!.endedAt]).toEqual([7, 21, at(-620)]);
  });
  it("all: the open ones, then the finished ones, none twice", async () => {
    const pages = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((p) => list({ show: "all" }, p)));
    expect(new Set(pages.flatMap((p) => p.rows.map((w) => w.id))).size).toBe(624);
    expect(pages[0].rows.slice(0, 4).map((w) => w.finished)).toEqual([false, false, false, true]);
  });
  it("a search and an owner reach the oldest finished one", async () => {
    expect(await list({ show: "finished", q: "hidpiller" })).toMatchObject({ total: 1, counts: { open: 0, finished: 1, all: 1 } });
    expect(await list({ show: "finished", owner: String(me) })).toMatchObject({ total: 3, counts: { open: 0, finished: 3 } });
    expect((await list({ show: "finished", owner: "none" })).total).toBe(618);
  });
  it("another business has its own", async () => expect((await load(other, parseJobs({ show: "all" }), 1, now)).rows).toHaveLength(2));
});
