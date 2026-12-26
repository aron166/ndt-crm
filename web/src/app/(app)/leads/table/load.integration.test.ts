// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The rows of the sales table on a real database: what a closed one says. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!enabled)("rows of the sales table (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let tenantId: number, other: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    const mark = Date.now();
    tenantId = (await db.tenant.create({ data: { name: "IT Rows", slug: `it-rows-${mark}` } })).id;
    other = (await db.tenant.create({ data: { name: "IT Rows B", slug: `it-rows-b-${mark}` } })).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  it("a lost one says why and when, newest first; an open one of nobody goes by its subject without its lead-in", async () => {
    const { loadLeadRows } = await import("./load");
    const { inScope, parseQuery, sortRows } = await import("./rows");
    const [older, newer] = [new Date("2026-03-01T10:00:00Z"), new Date("2026-03-05T10:00:00Z")];
    const lead = (o: object) => db.lead.create({ data: { tenantId, subject: "Minta érdeklődés: Pincefal", status: "contacting", ...o } });
    const lost = await lead({ status: "lost", outcome: "lost", lostReason: "price", closedAt: older });
    const own = await lead({ status: "lost", outcome: "lost", lostReason: "Tavasszal újra", closedAt: newer });
    const open = await lead({});
    await lead({ tenantId: other, status: "lost", outcome: "lost", closedAt: newer });

    const { rows, total } = await loadLeadRows(tenantId);
    expect(total).toBe(3);
    const query = parseQuery({ show: "closed" });
    const closed = sortRows(inScope(rows, query, newer), query.sort, query.desc);
    expect(closed.map((r) => [r.id, r.closed, r.lostReason])).toEqual([[own.id, newer, "Tavasszal újra"], [lost.id, older, expect.any(String)]]);
    expect(rows.find((r) => r.id === open.id)).toMatchObject({ name: "Pincefal", title: null, closed: null, lostReason: null });
  });
});
