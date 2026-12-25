// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, describe, it, vi } from "vitest";

/** What the customer holds is what we hold. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Kiküldött ajánlat";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({ ...(await orig<typeof import("@/lib/actor")>()), requireCrmUser: async () => null, requirePermission: async () => null, getActor: async () => ({ userId: null, email: null }) }));

describe.skipIf(!enabled)("changing an offer that went out (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let quotes: typeof import("@/app/actions/quotes");
  let companyId: number;
  async function clean() {
    await db.quote.deleteMany({ where: { company: { name: MARK } } });
    await db.company.deleteMany({ where: { name: MARK } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    quotes = await import("@/app/actions/quotes");
  });
  beforeEach(async () => {
    await clean();
    companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const input = (title: string, unitRate: number) =>
    ({ companyId, title, vatRate: 27, lines: [{ description: "Vizsgálat", quantity: 1, unit: "db", unitRate }] }) as unknown as Parameters<typeof quotes.updateQuote>[1];
  const read = (id: number) => db.quote.findUniqueOrThrow({ where: { id }, include: { items: true } });

  async function draft() {
    const r = await quotes.createQuote(input("Vizsgálat", 100_000));
    if ("error" in r) throw new Error(r.error);
    return r.id;
  }

  it.each(["sending", "sent", "accepted"])("in the state %s it is neither changed nor deleted", async (status) => {
    const id = await draft();
    await db.quote.update({ where: { id }, data: { status } });
    expect(await quotes.updateQuote(id, input("Más", 1))).toHaveProperty("error");
    expect(await quotes.deleteQuote(id)).toHaveProperty("error");
    const q = await read(id);
    expect([q.title, Number(q.netAmount), q.items.length]).toEqual(["Vizsgálat", 100_000, 1]);
  });
  it.each(["draft", "rejected", "expired"])("in the state %s it still can be", async (status) => {
    const id = await draft();
    await db.quote.update({ where: { id }, data: { status } });
    expect(await quotes.updateQuote(id, input("Új tárgy", 200_000))).toEqual({ success: true });
    const q = await read(id);
    expect([q.title, Number(q.netAmount), q.items.length]).toEqual(["Új tárgy", 200_000, 1]);
    expect(await quotes.deleteQuote(id)).toEqual({ success: true });
    expect(await db.quote.count({ where: { id } })).toBe(0);
  });

  const same = async (id: number) => { const q = await read(id); return [q.title, Number(q.netAmount), q.items.length]; };

  it.each(["expired", "rejected", "accepted"] as const)("marked %s after it went out, it stays as the customer has it", async (next) => {
    const id = await draft();
    expect(await quotes.setQuoteStatus(id, "sent")).toEqual({ success: true });
    const { sentAt } = await read(id);
    expect(await quotes.setQuoteStatus(id, next)).toEqual({ success: true });
    expect(await quotes.updateQuote(id, input("Más", 1))).toHaveProperty("error");
    expect(await quotes.deleteQuote(id)).toHaveProperty("error");
    expect(await quotes.setQuoteStatus(id, "draft")).toHaveProperty("error");
    expect(await quotes.setQuoteStatus(id, "sent")).toEqual({ success: true });
    expect(await same(id)).toEqual(["Vizsgálat", 100_000, 1]);
    expect(await read(id)).toMatchObject({ status: "sent", sentAt });
  });
  it("an offer that went out does not become a draft, one that never did still can", async () => {
    const id = await draft();
    await quotes.setQuoteStatus(id, "sent");
    expect(await quotes.setQuoteStatus(id, "draft")).toHaveProperty("error");
    expect(await read(id)).toMatchObject({ status: "sent" });
    const other = await draft();
    await quotes.setQuoteStatus(other, "expired");
    expect(await quotes.setQuoteStatus(other, "draft")).toEqual({ success: true });
    expect(await quotes.updateQuote(other, input("Új tárgy", 200_000))).toEqual({ success: true });
  });
  it.each(["draft", "sent", "accepted", "rejected", "expired"] as const)("while it is being sent it cannot be marked %s", async (next) => {
    const id = await draft();
    await db.quote.update({ where: { id }, data: { status: "sending" } });
    expect(await quotes.setQuoteStatus(id, next)).toHaveProperty("error");
    expect(await read(id)).toMatchObject({ status: "sending", sentAt: null, acceptedAt: null });
  });
});
