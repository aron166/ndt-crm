// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A run of the Explee sync always gets through its list, on a real database with a fake Explee: one contact that fails, or a run
 * that is out of time, does not make the next one start over. Skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Szinkron vége";
const SLUG = "it-explee-finish";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(), auditNow: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));
vi.mock("@/lib/integrations/explee", async (orig) => ({ ...(await orig<object>()), getExpleeCreds: async () => ({ apiKey: "test", projectId: 71 }) }));

describe.skipIf(!enabled)("the Explee sync gets to the end of its list (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let syncExplee: (typeof import("@/lib/leads/explee-sync"))["syncExplee"];
  let tenant: number;
  /** Who replied, when, and who cannot be read. */
  let people: { id: string; at: string }[] = [];
  let broken = new Set<string>();
  let read: string[] = [];

  const explee = (async (input: URL | string) => {
    const url = new URL(String(input));
    const p = url.pathname.replace("/public/api/v1", "");
    const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (p === "/autogtm/campaigns") return json({ campaigns: [{ id: 5, name: "Kivitelezők december" }] });
    if (p === "/autogtm/hot-leads") return json({ leads: [] });
    if (p.endsWith("/inbox")) return json({ contacts: url.searchParams.get("tab") === "need_reply" ? people.map((x) => ({ person_id: x.id, campaign_id: 5, latest_intent: "question", reply_count: 1, latest_reply_at: x.at })) : [] });
    const id = p.split("/").at(-1)!;
    read.push(id);
    if (broken.has(id)) return json({}, 500);
    return json({
      latest_intent: "question", lead: { name: `Teszt ${id}`, email: `${id}@pelda.example.test`, company_name: `${MARK} ${id}` },
      messages: [{ id: `${id}-1`, type: "reply", subject: "Re", body_text: "Mennyibe kerül?", intent: "question", ts: people.find((x) => x.id === id)!.at }],
    });
  }) as unknown as typeof fetch;
  const run = async (o: { full?: boolean; budgetMs?: number } = {}) => {
    read = [];
    const res = await syncExplee(tenant, explee, o.full ?? false, o.budgetMs);
    if ("error" in res) throw new Error(res.error);
    return res;
  };
  const leads = () => db.lead.count({ where: { tenantId: tenant } });

  async function clean() {
    const own = { tenant: { slug: SLUG } };
    await db.task.deleteMany({ where: own });
    await db.interaction.deleteMany({ where: own });
    await db.leadStatusHistory.deleteMany({ where: { lead: own } });
    await db.lead.deleteMany({ where: own });
    await db.contact.deleteMany({ where: own });
    await db.appEvent.deleteMany({ where: own });
    await db.person.deleteMany({ where: own });
    await db.company.deleteMany({ where: own });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ syncExplee } = await import("@/lib/leads/explee-sync"));
    tenant = (await db.tenant.upsert({ where: { slug: SLUG }, update: {}, create: { name: MARK, slug: SLUG } })).id;
  });
  beforeEach(async () => {
    await clean();
    await db.tenant.update({ where: { id: tenant }, data: { settings: { keep: 1 } } });
    broken = new Set();
    people = ["a", "b", "c", "d"].map((id) => ({ id, at: "2026-12-20T09:00:00Z" }));
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  it("one contact that always fails: the next run reads only that one again, and after the new ones", async () => {
    broken = new Set(["b"]);
    expect(await run()).toMatchObject({ created: 3, errors: 1, left: 0 });
    expect(read).toEqual(["a", "b", "c", "d"]);
    expect(await run()).toMatchObject({ errors: 1 });
    expect(read).toEqual(["b"]);
    people.push({ id: "e", at: new Date(Date.now() + 60_000).toISOString() });
    expect(await run()).toMatchObject({ created: 1, errors: 1 });
    expect(read).toEqual(["e", "b"]);
    broken = new Set();
    people.pop();
    expect(await run()).toMatchObject({ created: 1, errors: 0 });
    await run();
    expect(read).toEqual([]);
    expect(await leads()).toBe(5);
    expect((await db.tenant.findUniqueOrThrow({ where: { id: tenant } })).settings).toMatchObject({ keep: 1 });
  });

  it.each([false, true])("a run that is out of time goes on where it stopped (read everything: %s)", async (full) => {
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await run({ full: full && i === 0, budgetMs: 0 });
      expect(res).toMatchObject({ errors: 0, left: 3 - i });
      order.push(...read);
    }
    expect(order).toEqual(["a", "b", "c", "d"]);
    expect(await leads()).toBe(4);
  });

  it("two runs at once lose nobody", async () => {
    // Both may start the same lead. The database keeps one, and the run that came second reads that person once more: never a loss.
    const names = async () => (await db.lead.findMany({ where: { tenantId: tenant }, select: { company: { select: { name: true } } } })).map((l) => l.company?.name.slice(-1)).sort();
    broken = new Set(["b", "c"]);
    await Promise.all([run(), run()]);
    expect(await names()).toEqual(["a", "d"]);
    broken = new Set(["b"]);
    await run();
    expect(read).toEqual(expect.arrayContaining(["b", "c"]));
    expect(await names()).toEqual(["a", "c", "d"]);
    await run();
    expect(read).toEqual(["b"]);
    broken = new Set();
    await run();
    expect(await names()).toEqual(["a", "b", "c", "d"]);
  });
});
