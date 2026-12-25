import { describe, it, expect, vi, beforeEach } from "vitest";

const ingest = vi.fn();
// What the platform runs after the answer: started here at once, and `post` waits for it, as the function would.
const later = vi.hoisted(() => ({ jobs: [] as Promise<unknown>[] }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (f: () => Promise<unknown>) => { later.jobs.push(f()); } }));
vi.mock("@/lib/app-key-auth", () => ({ validateAppKey: vi.fn(async () => ({ keyId: 1, tenantId: 1, appSlug: "betonscan_landing" })), rateLimit: vi.fn(() => true) }));
/* eslint-disable @typescript-eslint/no-explicit-any */
const dbm = vi.hoisted(() => ({ $transaction: async (f: (tx: unknown) => unknown) => f({}), $executeRaw: vi.fn(), lead: { findFirst: vi.fn(), findMany: vi.fn(async (_a: { where: Record<string, any> }): Promise<unknown[]> => []), count: vi.fn(async (_a: { where: Record<string, any> }) => 0) } }));
vi.mock("@/lib/db", () => ({ db: dbm }));
vi.mock("@/lib/leads/ingest", () => ({ ingestLead: (...a: unknown[]) => ingest(...a), appThreadKey: (a: string, k: string) => `app~${a}~${k}` }));
const side = { life: vi.fn(), alert: vi.fn(), ping: vi.fn(), reply: vi.fn(), intro: vi.fn(), auto: vi.fn() };
vi.mock("@/lib/leads/lifecycle-sweep", () => ({ startLeadLifecycle: (...a: unknown[]) => side.life(...a) }));
vi.mock("@/lib/leads/form-alert", () => ({ sendFormAlert: (...a: unknown[]) => side.alert(...a) }));
vi.mock("@/lib/leads/intake-notify", () => ({ sendAutoReply: (...a: unknown[]) => side.reply(...a), sendLeadPing: (...a: unknown[]) => side.ping(...a) }));
vi.mock("@/lib/leads/intro", () => ({ sendIntroMaterial: (...a: unknown[]) => side.intro(...a) }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: (...a: unknown[]) => side.auto(...a) }));
const reportErrorMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/report-error", () => ({ reportError: reportErrorMock }));

import { Prisma } from "@prisma/client";
import { POST, GET, OPTIONS } from "./route";
import { LEAD_API_SELECT } from "@/lib/leads/api";

const body = { company_name: "Minta Kft.", contact_email: "a@minta.hu", send_intro: true };
const answer = (b: unknown, h: Record<string, string> = {}) =>
  POST(new Request("http://x/api/leads", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer k", ...h }, body: JSON.stringify(b) }));

const post = async (...a: Parameters<typeof answer>) => { const r = await answer(...a); await Promise.all(later.jobs.splice(0)); return r; };

beforeEach(() => { later.jobs.length = 0; reportErrorMock.mockReset(); ingest.mockReset(); dbm.$executeRaw.mockReset(); dbm.lead.findFirst.mockReset(); Object.values(side).forEach((f) => f.mockReset()); });

describe("POST /api/leads Idempotency-Key", () => {
  it("the header reaches ingest as idempotency_key; CORS allows the header", async () => {
    ingest.mockResolvedValue({ leadId: 5, deduped: false, companyId: 1, personId: 2, tier: null });
    expect((await post(body, { "Idempotency-Key": "Key-1" })).status).toBe(201);
    expect(ingest.mock.calls[0][0]).toMatchObject({ idempotency_key: "key-1" });
    expect((await OPTIONS()).headers.get("Access-Control-Allow-Headers")).toContain("Idempotency-Key");
  });
  it("the body field works alone; header and body that disagree are refused before any write", async () => {
    ingest.mockResolvedValue({ leadId: 5, deduped: false, companyId: 1, personId: 2, tier: null });
    await post({ ...body, idempotency_key: "k2" });
    expect(ingest.mock.calls[0][0]).toMatchObject({ idempotency_key: "k2" });
    ingest.mockClear();
    const r = await post({ ...body, idempotency_key: "a" }, { "Idempotency-Key": "b" });
    expect(r.status).toBe(400);
    expect(ingest).not.toHaveBeenCalled();
  });
  it("a repeat returns the first result and fires no intro, alert, auto-reply or automation", async () => {
    ingest.mockResolvedValue({ leadId: 5, deduped: true, companyId: 1 });
    const r = await post(body, { "Idempotency-Key": "k3" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, leadId: 5, deduped: true });
    for (const [n, f] of Object.entries(side)) expect(f, n).not.toHaveBeenCalled();
  });
  it("no key: unchanged, a normal create", async () => {
    ingest.mockResolvedValue({ leadId: 6, deduped: false, companyId: 1, personId: 2, tier: null });
    expect((await post(body)).status).toBe(201);
    expect(ingest.mock.calls[0][0].idempotency_key).toBeUndefined();
  });
});

const dup = (ageSec: number, effectsDone = false) => ({
  leadId: 5, deduped: true, companyId: 1, personId: 2, viaIdempotencyKey: true,
  leadCreatedAt: new Date(Date.now() - ageSec * 1000), effectsDone,
});
const fired = () => Object.entries(side).filter(([, f]) => f.mock.calls.length > 0).map(([n]) => n).sort();
const ALL = ["alert", "auto", "intro", "life", "ping", "reply"];

describe("Idempotency-Key: post-commit effects are recoverable", () => {
  it("(a) a repeat within 60 s fires nothing and writes no marker (the first request is still running them)", async () => {
    ingest.mockResolvedValue(dup(5));
    const r = await post(body, { "Idempotency-Key": "k" });
    expect(r.status).toBe(200);
    expect(fired()).toEqual([]);
    expect(dbm.$executeRaw).not.toHaveBeenCalled();
  });
  it("(b) a repeat after 60 s on an unmarked lead fires each effect exactly once and sets the marker", async () => {
    ingest.mockResolvedValue(dup(120));
    const r = await post({ ...body, channel: "landing" }, { "Idempotency-Key": "k" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ deduped: true, leadId: 5, effectsRecovered: true });
    expect(fired()).toEqual(ALL);
    for (const f of Object.values(side)) expect(f).toHaveBeenCalledTimes(1);
    expect(dbm.$executeRaw).toHaveBeenCalledTimes(1);
    expect(dbm.$executeRaw.mock.calls[0][0].join("?")).toContain("effects_done_at");
    expect(dbm.$executeRaw.mock.calls[0].slice(1)).toContain(5);
  });
  it("(c) a repeat on a marked lead fires nothing, however old", async () => {
    ingest.mockResolvedValue(dup(9999, true));
    expect((await post(body, { "Idempotency-Key": "k" })).status).toBe(200);
    expect(fired()).toEqual([]);
    expect(dbm.$executeRaw).not.toHaveBeenCalled();
  });
  it("(d) no key: effects fire as before and no marker is written; with a key, a first post fires then marks", async () => {
    ingest.mockResolvedValue({ leadId: 6, deduped: false, companyId: 1, personId: 2, tier: null });
    expect((await post({ ...body, channel: "landing" })).status).toBe(201);
    expect(fired()).toEqual(ALL);
    expect(dbm.$executeRaw).not.toHaveBeenCalled();
    Object.values(side).forEach((f) => f.mockReset());
    expect((await post({ ...body, channel: "landing" }, { "Idempotency-Key": "k" })).status).toBe(201);
    expect(fired()).toEqual(ALL);
    expect(dbm.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it("a thread_key dedupe (no idempotency key) never recovers anything", async () => {
    ingest.mockResolvedValue({ leadId: 5, deduped: true, companyId: 1 });
    await post(body);
    expect(fired()).toEqual([]);
  });
});

describe("a slow mail service", () => {
  const created = { leadId: 6, deduped: false, companyId: 1, personId: 2, tier: null };
  it("the answer does not wait for it, and the first call was saved before any mail", async () => {
    vi.useFakeTimers();
    try {
      ingest.mockResolvedValue(created);
      const nineSeconds = () => new Promise((r) => setTimeout(r, 9_000, "email"));
      side.intro.mockImplementation(nineSeconds);
      side.alert.mockImplementation(nineSeconds);
      let r: Response | undefined;
      void answer({ ...body, channel: "landing" }, { "Idempotency-Key": "k" }).then((x) => { r = x; });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(r?.status).toBe(201);
      expect(await r!.json()).not.toHaveProperty("intro"); // not known yet
      expect(side.life).toHaveBeenCalledTimes(1);
      expect(side.life.mock.invocationCallOrder[0]).toBeLessThan(side.intro.mock.invocationCallOrder[0]);
      expect(dbm.$executeRaw).not.toHaveBeenCalled(); // not marked done while it still runs
      await vi.advanceTimersByTimeAsync(20_000);
      expect(fired()).toEqual(ALL);
      expect(dbm.$executeRaw).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it("a quick intro is still named in the answer", async () => {
    ingest.mockResolvedValue(created);
    side.intro.mockResolvedValue("email");
    expect(await (await post(body)).json()).toMatchObject({ ok: true, leadId: 6, intro: "email" });
  });
});

describe("Idempotency-Key: unique-index race (simulated at the route; the index itself is the existing thread_key one, not run on Postgres here)", () => {
  it("the loser of a race re-reads the winner by the namespaced key and answers deduped", async () => {
    ingest.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x", meta: { target: ["tenant_id", "thread_key"] } }));
    dbm.lead.findFirst.mockResolvedValue({ id: 77, companyId: 3 });
    const r = await post(body, { "Idempotency-Key": "K" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, leadId: 77, deduped: true });
    expect(dbm.lead.findFirst.mock.calls[0][0].where).toMatchObject({ tenantId: 1, threadKey: { in: ["app~betonscan_landing~idem~k"] } });
    expect(fired()).toEqual([]);
  });
});

describe("Idempotency-Key: a failed stamp never fails the request", () => {
  it("stamp write throws on a first post: still 201, effects ran exactly once, failure logged without personal data", async () => {
    ingest.mockResolvedValue({ leadId: 6, deduped: false, companyId: 1, personId: 2, tier: null });
    dbm.$executeRaw.mockRejectedValue(new Error("db down a@minta.hu"));
    const r = await post({ ...body, channel: "landing" }, { "Idempotency-Key": "k" });
    expect(r.status).toBe(201);
    for (const f of Object.values(side)) expect(f).toHaveBeenCalledTimes(1);
    expect(reportErrorMock).toHaveBeenCalledWith("api.leads.effects_stamp", expect.anything(), { leadId: 6 });
  });
  it("stamp write throws during a recovery: still the deduped 200", async () => {
    ingest.mockResolvedValue(dup(120));
    dbm.$executeRaw.mockRejectedValue(new Error("x"));
    const r = await post(body, { "Idempotency-Key": "k" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ deduped: true, effectsRecovered: true });
  });
});

describe("GET /api/leads updated_since", () => {
  const get = (qs = "") => GET(new Request(`http://x/api/leads${qs}`, { headers: { authorization: "Bearer k" } }));
  beforeEach(() => { dbm.lead.findMany.mockClear(); dbm.lead.count.mockClear(); });
  it("becomes where.updatedAt.gte and keeps the tenant filter", async () => {
    expect((await get("?updated_since=2026-11-01T00:00:00Z")).status).toBe(200);
    expect(dbm.lead.findMany.mock.calls[0][0].where).toEqual({ tenantId: 1, updatedAt: { gte: new Date("2026-11-01T00:00:00Z") } });
    expect(dbm.lead.count.mock.calls[0][0].where.updatedAt.gte).toEqual(new Date("2026-11-01T00:00:00Z"));
  });
  it("invalid is 400", async () => {
    expect((await get("?updated_since=nope")).status).toBe(400);
  });
  it("absent: no updatedAt in where", async () => {
    await get();
    expect(dbm.lead.findMany.mock.calls[0][0].where).toEqual({ tenantId: 1 });
  });
  it("the select exposes updatedAt", () => {
    expect(LEAD_API_SELECT.updatedAt).toBe(true);
  });
});

describe("POST /api/leads external_id", () => {
  it("becomes the idempotency key ext~<lowercased id>, winning over a header", async () => {
    ingest.mockResolvedValue({ leadId: 5, deduped: false, companyId: 1, personId: 2, tier: null });
    expect((await post({ ...body, external_id: " ABC-1 " }, { "Idempotency-Key": "other" })).status).toBe(201);
    expect(ingest.mock.calls[0][0]).toMatchObject({ idempotency_key: "ext~abc-1", external_id: "abc-1" });
  });
  it("a repeat answers 200 deduped and fires no side effects", async () => {
    ingest.mockResolvedValue({ leadId: 5, deduped: true, companyId: 1 });
    const r = await post({ ...body, external_id: "ABC-1" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, leadId: 5, deduped: true });
    for (const [n, f] of Object.entries(side)) expect(f, n).not.toHaveBeenCalled();
  });
  it("too long is 400 before any write", async () => {
    expect((await post({ ...body, external_id: "x".repeat(191) })).status).toBe(400);
    expect(ingest).not.toHaveBeenCalled();
  });
});

describe("a refused post leaves a trace, without personal data", () => {
  it.each([
    [{ company_name: "Minta Kft.", contact_email: "rossz cím", contact_phone: "+36301111111" }, "contact_email"],
    [{ contact_phone: "+36301111111" }, "company_name"],
  ])("%j", async (b, field) => {
    expect((await post(b)).status).toBe(400);
    expect(reportErrorMock).toHaveBeenCalledWith("api.leads.refused", expect.any(Error), { sourceApp: "betonscan_landing" });
    const said = String(reportErrorMock.mock.calls[0][1]);
    expect(said).toContain(field);
    for (const secret of ["rossz", "3630", "Minta"]) expect(said).not.toContain(secret);
  });
  it("a body that is not JSON", async () => {
    expect((await POST(new Request("http://x/api/leads", { method: "POST", headers: { authorization: "Bearer k" }, body: "{" }))).status).toBe(400);
    expect(reportErrorMock).toHaveBeenCalledTimes(1);
  });
});
