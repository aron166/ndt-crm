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

    const { rows } = await loadLeadRows(tenantId);
    expect(rows).toHaveLength(3);
    const query = parseQuery({ show: "closed" });
    const closed = sortRows(inScope(rows, query, newer), query.sort, query.desc, newer);
    expect(closed.map((r) => [r.id, r.closed, r.lostReason])).toEqual([[own.id, newer, "Tavasszal újra"], [lost.id, older, expect.any(String)]]);
    expect(rows.find((r) => r.id === open.id)).toMatchObject({ name: "Pincefal", title: null, closed: null, lostReason: null });
  });

  it("an open one is never cut off by newer closed ones, and what is over is counted without being read", async () => {
    const { closedTally, loadLeadRows } = await import("./load");
    const { inScope, parseQuery } = await import("./rows");
    const own = (await db.tenant.create({ data: { name: "IT Many", slug: `it-many-${Date.now()}` } })).id;
    const user = await db.user.create({ data: { tenantId: own, name: "IT", email: `it-many-${Date.now()}@x.test`, passwordHash: "x" } });
    const lead = (o: object) => db.lead.create({ data: { tenantId: own, subject: "IT", status: "contacting", ...o } });
    const old = await lead({ subject: "Régi nyitott" });
    const settle = await lead({ status: "won", outcome: "open" }); // stage and outcome disagree: a person has to look
    const reopened = await lead({ status: "new", outcome: "won" });
    await db.lead.createMany({ data: Array.from({ length: 1100 }, (_, i) => ({ tenantId: own, subject: `IT ${i}`, status: "lost", outcome: "lost", source: i % 2 ? "web" : "landing", assignedToId: i < 300 ? user.id : null, tier: i < 10 ? "A" : null, closedAt: new Date() })) });
    await db.lead.create({ data: { tenantId: other, subject: "IT", status: "lost", outcome: "lost" } });

    const all = (await loadLeadRows(own)).rows;
    expect(all).toHaveLength(1103);
    expect(all.map((r) => r.id)).toContain(old.id);
    const open = (await loadLeadRows(own, "open")).rows, closed = (await loadLeadRows(own, "closed")).rows;
    expect(open.map((r) => r.id).sort()).toEqual([old.id, settle.id, reopened.id].sort());
    expect([...open, ...closed].map((r) => r.id).sort()).toEqual(all.map((r) => r.id).sort());
    // What the views say without reading the closed ones is what they show once they are read.
    const tally = await closedTally(own), now = new Date();
    for (const raw of [{}, { owner: String(user.id) }, { owner: "none" }, { source: "Website" }, { tier: "A" }, { source: "Phone" }]) {
      const query = parseQuery({ ...raw, show: "closed" });
      expect(inScope(open, query, now).length + tally(query)).toBe(inScope(all, query, now).length);
    }
  });

  it("the card on the board says the same stage, money and next step as the row in the list", async () => {
    const { loadLeadRows } = await import("./load");
    const { loadCards } = await import("../board/load");
    const { DEFAULT_LEAD_STATUSES } = await import("@/lib/leads/statuses");
    const { DEFAULT_TRANSITIONS } = await import("@/lib/leads/lifecycle");
    const own = (await db.tenant.create({ data: { name: "IT Board", slug: `it-board-${Date.now()}` } })).id, due = new Date("2026-12-20T09:00:00Z"), now = new Date("2026-12-22T09:00:00Z");
    const { id: companyId } = await db.company.create({ data: { tenantId: own, name: "IT Kft." } });
    const priced = await db.lead.create({ data: { tenantId: own, companyId, subject: "IT", status: "contacting", estimatedValue: 180000, nextAction: "Hívás", nextDue: due } });
    await db.quote.create({ data: { tenantId: own, companyId, leadId: priced.id, title: "IT", quoteNumber: `IT-${Date.now()}`, status: "sent", netAmount: 480000, sentAt: due } });
    const booked = await db.lead.create({ data: { tenantId: own, subject: "IT", status: "discovery_booked", estimatedValue: 95000 } });
    const { rows } = await loadLeadRows(own, "open");
    const cardsNow = async () => loadCards(own, (await loadLeadRows(own, "open")).rows, DEFAULT_LEAD_STATUSES, DEFAULT_TRANSITIONS, now), cards = await cardsNow();
    expect(cards.map((c) => [c.id, c.kind, c.word, c.value])).toEqual([[booked.id, "working", "Meeting booked", 95000], [priced.id, "offer", "Calling", 480000]]);
    expect(cards[1]).toMatchObject({ nextAction: "Hívás", nextDue: rows[1].nextDue!.toISOString(), callbackDueAt: null, held: false });
    expect(rows[1].nextDue).toEqual(new Date("2026-12-20")); // nobody agreed the hour, also not with a call that a rule planned
    const call = await db.task.create({ data: { tenantId: own, companyId, leadId: priced.id, title: "Hívás", type: "call", status: "created", dueDate: due, setMembership: ["w2_lifecycle"] } });
    expect((await cardsNow())[1]).toMatchObject({ nextDue: new Date("2026-12-20").toISOString(), callbackDueAt: null });
    await db.task.update({ where: { id: call.id }, data: { setMembership: ["callback"] } });
    expect((await cardsNow())[1]).toMatchObject({ nextDue: due.toISOString(), callbackDueAt: due.toISOString() });
    expect(await loadCards(tenantId, rows, DEFAULT_LEAD_STATUSES, DEFAULT_TRANSITIONS, now)).toEqual([]); // another business sees none of them
  });
});
