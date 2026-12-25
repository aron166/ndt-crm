import { describe, it, expect, vi, beforeEach } from "vitest";

// Explee sync (PR A): replies from Explee become CRM leads, read-only against Explee,
// no outbound of any kind. Every fixture below is synthetic.
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/leads/lifecycle-sweep", () => ({ startLeadLifecycle: vi.fn().mockResolvedValue(undefined), startHeldReply: vi.fn(), reopenOnHotReply: vi.fn() }));
vi.mock("@/lib/leads/reply-check", async (orig) => ({ ...(await orig<object>()), findHeldReplies: vi.fn().mockResolvedValue([]) }));
// Which lead is called has its own real-database table (reply-outcomes.integration).
vi.mock("@/lib/leads/hot-reply", async (orig) => ({ ...(await orig<object>()), callOnHotReply: vi.fn(async (_t: number, open: { id: number }[]) => open[0]?.id ?? null) }));
vi.mock("@/lib/leads/proposals", () => ({ mailCallId: (id: string) => `explee:${id}`, proposeLost: vi.fn().mockResolvedValue(true), withdrawAnswered: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/leads/actor-stamp", async () => ({ asActor: async (_: unknown, fn: (tx: unknown) => unknown) => fn((await import("@/lib/db")).db), stampActor: async () => undefined }));
vi.mock("@/lib/leads/intake-notify", () => ({ sendAutoReply: vi.fn(), sendLeadPing: vi.fn() }));
vi.mock("@/lib/leads/ingest", async (orig) => ({ ...(await orig<object>()), ingestLead: vi.fn(), resolveParty: vi.fn().mockResolvedValue({ companyId: 11, personId: 12, contactId: 13, companyReused: false, personReused: false }) }));
vi.mock("@/lib/tenant-settings", () => ({ setTenantSettings: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/crypto", () => ({ decrypt: (v: string) => v.replace(/^enc:/, ""), isEncrypted: (v: string) => v.startsWith("enc:") }));
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn((await import("@/lib/db")).db)),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    integrationCredential: { findUnique: vi.fn() },
    tenant: { findUnique: vi.fn() },
    user: { findFirst: vi.fn() },
    lead: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    interaction: { createMany: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    suppression: { upsert: vi.fn() },
    person: { updateMany: vi.fn() },
    contact: { updateMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { runAutomations } from "@/lib/automations/engine";
import { startLeadLifecycle } from "@/lib/leads/lifecycle-sweep";
import { callOnHotReply } from "@/lib/leads/hot-reply";
import { proposeLost } from "@/lib/leads/proposals";
import { sendAutoReply, sendLeadPing } from "@/lib/leads/intake-notify";
import { reportError } from "@/lib/report-error";
import { ingestLead } from "@/lib/leads/ingest";
import { setTenantSettings } from "@/lib/tenant-settings";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { expleeClient, getExpleeCreds } from "@/lib/integrations/explee";
import { isHot, readExplee } from "./reply-check";
import { syncExplee, EXPLEE_FIRST_SINCE, phoneFromReplies } from "./explee-sync";

type M = ReturnType<typeof vi.fn>;
const d = db as unknown as {
  integrationCredential: { findUnique: M }; tenant: { findUnique: M }; user: { findFirst: M };
  lead: { findFirst: M; findMany: M; updateMany: M }; interaction: { createMany: M; findFirst: M; findMany: M }; suppression: { upsert: M };
};
const ingest = ingestLead as unknown as M;

const PROFILE = {
  name: "Teszt Elek", email: "elek@pelda.example.test", job_title: "Műszaki vezető", company_name: "Példa Építő Kft.",
  company_domain: "pelda.example.test", linkedin_url: "https://linkedin.example.test/in/teszt", country: "HU", phone: "+36 1 000 0000",
};

function thread(intent: string | null) {
  return {
    latest_intent: intent,
    can_reply: true,
    lead: PROFILE,
    messages: [
      { id: "m1", type: "sent", subject: "Ajánlat", body_text: "Kimenő levél", ts: "2026-12-01T08:00:00Z" },
      { id: "m2", type: "reply", subject: "Re: Ajánlat", body_text: "Érdekel, hívjanak", intent, ts: "2026-12-02T09:30:00Z" },
    ],
  };
}

/** A fake Explee API: one project, one campaign, one replied contact. Records every request. */
function fakeExplee(intent: string | null = "hot_lead", onHotList = intent === "hot_lead", edit = (t: ReturnType<typeof thread>): object => t) {
  const calls: { url: string; method: string; key: string | null }[] = [];
  const fetchImpl = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url: url.pathname + url.search, method: init?.method ?? "GET", key: new Headers(init?.headers).get("X-API-Key") });
    const p = url.pathname.replace("/public/api/v1", "");
    let body: unknown = {};
    if (p === "/autogtm/campaigns") body = { campaigns: [{ id: 5, project_id: 71, name: "Kivitelezők december" }], total: 1 };
    else if (p === "/autogtm/hot-leads") body = onHotList
      ? { leads: [{ ...PROFILE, person_id: "p1", campaign_id: 5, why_hot: "Érdekel, hívjanak", became_hot_at: "2026-12-02T09:31:00Z" }], has_more: false }
      : { leads: [], has_more: false };
    else if (p === "/autogtm/projects/71/inbox") body = url.searchParams.get("tab") === "need_reply"
      ? { contacts: [{ person_id: "p1", campaign_id: 5, email: PROFILE.email, latest_intent: intent, reply_count: 1, latest_reply_at: "2026-12-02T09:30:00Z" }], has_more: false }
      : { contacts: [], has_more: false };
    else if (p === "/autogtm/campaigns/5/inbox/p1") body = edit(thread(intent));
    else return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

/** The one lead in the fake database, found by its Explee key or by its address. */
const stored = (by: "key" | "address", lead: object) => {
  const row = { id: 9, companyId: 3, contact: { personId: 4, email: PROFILE.email, person: null }, customFields: {}, outcome: "open", convertedDealId: null, sourceApp: "explee", createdAt: new Date("2026-12-01"), closedAt: null, statusEnteredAt: null, ...lead };
  d.lead.findFirst.mockImplementation(async (q: { where: { id?: number } }) => (by === "key" || q.where.id != null ? row : null));
  d.lead.findMany.mockImplementation(async (q: { where: { outcome?: string } }) => (q.where.outcome == null || q.where.outcome === row.outcome ? [row] : []));
};

beforeEach(() => {
  vi.clearAllMocks();
  d.lead.findFirst.mockReset(); d.lead.findMany.mockReset().mockResolvedValue([]); d.interaction.findMany.mockResolvedValue([]);
  d.integrationCredential.findUnique.mockResolvedValue({ isActive: true, credentials: { apiKey: "enc:test-key", projectId: "71" } });
  d.tenant.findUnique.mockResolvedValue({ settings: {} });
  d.user.findFirst.mockResolvedValue({ id: 42 });
  d.lead.findFirst.mockResolvedValue(null);
  d.lead.updateMany.mockResolvedValue({ count: 1 });
  d.interaction.createMany.mockResolvedValue({ count: 2 });
  d.suppression.upsert.mockResolvedValue({ id: 1 });
  ingest.mockResolvedValue({
    leadId: 501, deduped: false, draftId: null, tier: null, companyId: 11, personId: 12, companyReused: false, personReused: false,
  });
});

const execute = db.$executeRaw as unknown as M;
/** The contacts the run wrote down for the next one. */
const toRead = () => JSON.parse(execute.mock.calls.at(-1)!.slice(1).find((v) => typeof v === "string" && v.startsWith("{")));

describe("syncExplee", () => {
  it("new hot lead: created through ingest, owned by Péter, metadata kept, thread saved once per message", async () => {
    const { fetchImpl, calls } = fakeExplee();
    const res = await syncExplee(1, fetchImpl);
    expect(res).toMatchObject({ created: 1, updated: 0, errors: 0 });

    expect(ingest).toHaveBeenCalledTimes(1);
    const [input, ctx] = ingest.mock.calls[0];
    expect(ctx).toMatchObject({ tenantId: 1, appSlug: "explee" });
    expect(input).toMatchObject({
      source: "explee", channel: "cold_email", campaign: "Kivitelezők december",
      company_name: PROFILE.company_name, contact_email: PROFILE.email, contact_phone: PROFILE.phone,
      idempotency_key: "explee~5~p1",
    });

    const update = d.lead.updateMany.mock.calls.find((c) => c[0].data.assignedToId !== undefined);
    expect(update?.[0]).toMatchObject({ where: { id: 501, tenantId: 1 }, data: { assignedToId: 42 } });
    const meta = d.lead.updateMany.mock.calls.map((c) => c[0].data.customFields).find(Boolean);
    expect(meta.explee).toMatchObject({
      personId: "p1", campaignId: 5, campaignName: "Kivitelezők december", intent: "hot_lead",
      whyHot: "Érdekel, hívjanak", jobTitle: PROFILE.job_title, domain: PROFILE.company_domain, linkedin: PROFILE.linkedin_url,
    });

    const im = d.interaction.createMany.mock.calls[0][0];
    expect(im.skipDuplicates).toBe(true);
    expect(im.data).toHaveLength(2);
    expect(im.data[0]).toMatchObject({ tenantId: 1, leadId: 501, callId: "explee:m1", direction: "outbound", type: "email" });
    expect(im.data[1]).toMatchObject({ callId: "explee:m2", direction: "inbound", occurredAt: new Date("2026-12-02T09:30:00Z") });

    // First run reads everything since the campaign start.
    expect(calls.some((c) => c.url.startsWith("/public/api/v1/autogtm/hot-leads") && c.url.includes(encodeURIComponent(EXPLEE_FIRST_SINCE)))).toBe(true);
    expect(setTenantSettings).toHaveBeenCalledWith(1, expect.objectContaining({ expleeLastSyncAt: expect.any(String) }));
    expect(calls.every((c) => c.key === "test-key")).toBe(true);
  });

  it("second run: the lead is found by its Explee key, nothing new is created", async () => {
    stored("key", { id: 501, customFields: { explee: { personId: "p1" } } });
    d.interaction.createMany.mockResolvedValue({ count: 0 });
    const res = await syncExplee(1, fakeExplee().fetchImpl);
    expect(ingest).not.toHaveBeenCalled();
    expect(res).toMatchObject({ created: 0, updated: 1, messages: 0 });
    expect(d.interaction.createMany.mock.calls[0][0]).toMatchObject({ skipDuplicates: true });
    expect(startLeadLifecycle).not.toHaveBeenCalled();
  });

  it("existing lead matched by e-mail gets the thread, no duplicate lead", async () => {
    stored("address", { customFields: { utm_source: "x" } });
    const res = await syncExplee(1, fakeExplee().fetchImpl);
    expect(ingest).not.toHaveBeenCalled();
    expect(res).toMatchObject({ created: 0, updated: 1 });
    expect(d.lead.findMany.mock.calls.every((c) => c[0].where.tenantId === 1)).toBe(true);
    const im = d.interaction.createMany.mock.calls[0][0];
    expect(im.data.every((r: { leadId: number; companyId: number; personId: number }) => r.leadId === 9 && r.companyId === 3 && r.personId === 4)).toBe(true);
    const meta = d.lead.updateMany.mock.calls.map((c) => c[0].data.customFields).find(Boolean);
    expect(meta).toMatchObject({ utm_source: "x", explee: { personId: "p1", campaignId: 5 } });
  });

  it("a cold no is saved on the company and person, but is no lead; unsubscribe goes to suppression", async () => {
    const res = await syncExplee(1, fakeExplee("unsubscribe").fetchImpl);
    expect(res).toMatchObject({ created: 0, skipped: 1, errors: 0 });
    expect(ingest).not.toHaveBeenCalled();
    expect(proposeLost).not.toHaveBeenCalled();
    const saved = d.interaction.createMany.mock.calls[0][0].data as { companyId: number; personId: number; leadId?: number }[];
    expect(saved).toHaveLength(2);
    expect(saved.every((r) => r.companyId === 11 && r.personId === 12 && r.leadId === undefined)).toBe(true);
    expect(d.suppression.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId_email: { tenantId: 1, email: PROFILE.email } },
    }));
  });

  it("not_interested: saved, not suppressed, no lead", async () => {
    await syncExplee(1, fakeExplee("not_interested").fetchImpl);
    expect(ingest).not.toHaveBeenCalled();
    expect(d.suppression.upsert).not.toHaveBeenCalled();
    expect(startLeadLifecycle).not.toHaveBeenCalled();
  });

  it("a no on an open lead only proposes closing it, tied to the mail that said it", async () => {
    stored("key", {});
    await syncExplee(1, fakeExplee("not_interested").fetchImpl);
    expect(proposeLost).toHaveBeenCalledWith({ tenantId: 1, leadId: 9, reason: "no_need", by: "explee", signalId: "m2", note: "Érdekel, hívjanak" });
    expect(d.lead.updateMany.mock.calls.every((c) => !("status" in c[0].data) && !("outcome" in c[0].data))).toBe(true);
  });

  it("no outbound action fires: automations skip outbound types, no auto reply or ping, only GET to Explee", async () => {
    const { fetchImpl, calls } = fakeExplee();
    await syncExplee(1, fetchImpl);
    expect(runAutomations).toHaveBeenCalledWith(expect.objectContaining({ type: "lead_created", skipActionTypes: OUTBOUND_ACTION_TYPES }));
    expect(startLeadLifecycle).toHaveBeenCalledWith(1, 501);
    expect(sendAutoReply).not.toHaveBeenCalled();
    expect(sendLeadPing).not.toHaveBeenCalled();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("negative reply on a won lead matched by e-mail: thread saved, lead stays won", async () => {
    stored("address", { outcome: "won", convertedDealId: 77 });
    await syncExplee(1, fakeExplee("not_interested").fetchImpl);
    expect(proposeLost).not.toHaveBeenCalled();
    expect(d.interaction.createMany).toHaveBeenCalled();
  });

  it("a proposal that cannot be saved counts as an error, and the contact is read again next time", async () => {
    stored("key", {});
    vi.mocked(proposeLost).mockRejectedValueOnce(new Error("db"));
    expect(await syncExplee(1, fakeExplee("unsubscribe").fetchImpl)).toMatchObject({ errors: 1 });
    expect(d.suppression.upsert).toHaveBeenCalled(); // the unsubscribe is recorded first
    expect(toRead()).toMatchObject({ "explee~5~p1": { campaignId: 5, personId: "p1", failed: true } });
  });

  it("a thread Explee no longer has (404) is skipped and does not block the mark", async () => {
    const { fetchImpl } = fakeExplee();
    const f = vi.fn(async (u: URL | string, init?: RequestInit) =>
      String(u).includes("/inbox/p1") ? new Response("gone", { status: 404 }) : fetchImpl(u, init));
    const res = await syncExplee(1, f as unknown as typeof fetch);
    expect(res).toMatchObject({ skipped: 1, errors: 0 });
    expect(setTenantSettings).toHaveBeenCalled();
  });

  it("not connected: returns an error and calls nothing", async () => {
    d.integrationCredential.findUnique.mockResolvedValue(null);
    const { fetchImpl, calls } = fakeExplee();
    expect(await syncExplee(1, fetchImpl)).toMatchObject({ error: expect.any(String) });
    expect(calls).toHaveLength(0);
  });

  it("a failed contact is written down before the mark moves, so the next run reads it and not all the others", async () => {
    ingest.mockRejectedValueOnce(new Error("boom"));
    const res = await syncExplee(1, fakeExplee().fetchImpl);
    expect(res).toMatchObject({ errors: 1 });
    expect(toRead()).toMatchObject({ "explee~5~p1": { campaignId: 5, personId: "p1", hot: true, seen: null, failed: true } });
    expect(execute.mock.invocationCallOrder.at(-1)).toBeLessThan(vi.mocked(setTenantSettings).mock.invocationCallOrder[0]);
  });

  it("when it cannot be written down the mark stays, so nobody is lost", async () => {
    ingest.mockRejectedValueOnce(new Error("boom"));
    execute.mockRejectedValueOnce(new Error("db"));
    await expect(syncExplee(1, fakeExplee().fetchImpl)).rejects.toThrow("db");
    expect(setTenantSettings).not.toHaveBeenCalled();
  });

  it("a hot reply read later than the others was in front of nobody, whatever the mark says", async () => {
    stored("key", { id: 501, outcome: "lost", customFields: { explee: { personId: "p1" } } });
    d.tenant.findUnique.mockResolvedValue({ settings: {
      expleeLastSyncAt: "2026-12-05T00:00:00.000Z", expleeToRead: { "explee~5~p1": { campaignId: 5, personId: "p1", intent: "hot_lead", hot: true, seen: "2026-12-01T00:00:00.000Z" } },
    } });
    expect(await syncExplee(1, fakeExplee().fetchImpl)).toMatchObject({ updated: 1 });
    expect(vi.mocked(callOnHotReply).mock.calls[0][5]).toMatchObject({ seenUntil: Date.parse("2026-12-01T00:00:00.000Z") });
  });

  it("every request has a time limit", async () => {
    const never = ((_: URL, init?: RequestInit) => new Promise((_ok, no) => init?.signal?.addEventListener("abort", () => no(init.signal!.reason)))) as unknown as typeof fetch;
    await expect(expleeClient("k", never, 10).get("/autogtm/campaigns")).rejects.toThrow(/timeout/i);
  });
});

describe("syncExplee: only a hot reply starts the call flow", () => {
  const savedMeta = () => d.lead.updateMany.mock.calls.map((c) => c[0].data.customFields).find(Boolean).explee;
  const existing = (explee: object) =>
    stored("key", { id: 501, companyId: 11, customFields: { explee } });

  it.each(["email_changed", "recipient_gone", "question", "something_explee_adds_later"])("new reply with intent %s: saved with its thread, no call task, no automations, not closed", async (intent) => {
    const res = await syncExplee(1, fakeExplee(intent).fetchImpl);
    expect(res).toMatchObject({ created: 1, errors: 0 });
    expect(d.interaction.createMany).toHaveBeenCalled();
    expect(savedMeta()).toMatchObject({ intent, hot: false });
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(runAutomations).not.toHaveBeenCalled();
    expect(proposeLost).not.toHaveBeenCalled();
  });

  it.each(["out_of_office", "auto_reply", "bounce", "bounced"])("%s is still no lead at all", async (intent) => {
    expect(await syncExplee(1, fakeExplee(intent).fetchImpl)).toMatchObject({ created: 0, skipped: 1 });
    expect(ingest).not.toHaveBeenCalled();
  });

  it.each(["email_changed", "question", "out_of_office", "auto_reply"])("on the hot list, and %s was only their last mail: still a hot lead", async (intent) => {
    expect(await syncExplee(1, fakeExplee(intent, true).fetchImpl)).toMatchObject({ created: 1, skipped: 0, errors: 0 });
    expect(startLeadLifecycle).toHaveBeenCalledWith(1, 501);
    expect(runAutomations).toHaveBeenCalledTimes(1);
    expect(savedMeta()).toMatchObject({ intent, hot: true, whyHot: "Érdekel, hívjanak" });
  });

  it("on the hot list but their last word is no: a lead, not called, closing proposed", async () => {
    await syncExplee(1, fakeExplee("not_interested", true).fetchImpl);
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(proposeLost).toHaveBeenCalledWith(expect.objectContaining({ leadId: 501 }));
  });

  it("why they were hot is not wiped by a later run that no longer lists them", async () => {
    existing({ personId: "p1", intent: "email_changed", whyHot: "Érdekel" });
    await syncExplee(1, fakeExplee("email_changed").fetchImpl);
    expect(savedMeta()).toMatchObject({ hot: true, whyHot: "Érdekel" });
  });

  it.each([
    { intent: "not_interested", whyHot: "Érdekel" }, { intent: "unsubscribe", hot: true }, { intent: "question", saidNo: true, whyHot: "Érdekel" },
  ])("after a no (%o) a neutral mail does not make them hot, on the hot list or not", async (before) => {
    for (const onHotList of [true, false]) {
      existing(before);
      await syncExplee(1, fakeExplee("question", onHotList).fetchImpl);
      expect(d.lead.updateMany.mock.calls.at(-1)![0].data.customFields.explee).toMatchObject({ hot: false, saidNo: true });
    }
    // No intent at all from the thread: the old hot-list entry alone is no news.
    existing(before);
    await syncExplee(1, fakeExplee(null, true).fetchImpl);
    expect(callOnHotReply).not.toHaveBeenCalled();
    expect(isHot(readExplee(d.lead.updateMany.mock.calls.at(-1)![0].data.customFields))).toBe(false); // nor at the next run
    existing(before);
    await syncExplee(1, fakeExplee("hot_lead").fetchImpl);
    expect(d.lead.updateMany.mock.calls.at(-1)![0].data.customFields.explee).toMatchObject({ hot: true, saidNo: false });
  });

  it("a no we only see in the thread, under a later auto-reply, starts no call either", async () => {
    const noFirst = (t: ReturnType<typeof thread>) => ({ ...t, messages: [{ id: "m0", type: "reply", subject: "Re", body_text: "Nem kérjük.", intent: "unsubscribe", ts: "2026-12-02T08:00:00Z" }, ...t.messages.slice(1)] });
    await syncExplee(1, fakeExplee("auto_reply", true, noFirst).fetchImpl);
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(savedMeta()).toMatchObject({ hot: false, saidNo: true });
  });

  it("a waiting lead that turns hot: its call starts, before the stored intent changes", async () => {
    existing({ personId: "p1", intent: "email_changed" });
    await syncExplee(1, fakeExplee("hot_lead").fetchImpl);
    expect(callOnHotReply).toHaveBeenCalledWith(1, [expect.objectContaining({ id: 501 })], [], 501, "explee", expect.objectContaining({ words: "Érdekel, hívjanak" }));
    expect(vi.mocked(callOnHotReply).mock.invocationCallOrder[0]).toBeLessThan(d.lead.updateMany.mock.invocationCallOrder[0]);
    expect(savedMeta()).toMatchObject({ intent: "hot_lead", hot: true });
  });

  it.each([{ intent: "hot_lead" }, { intent: "question", hot: true }])("a lead that was hot once stays hot when the next reply is something else (%o)", async (before) => {
    existing(before);
    await syncExplee(1, fakeExplee("email_changed").fetchImpl);
    expect(savedMeta()).toMatchObject({ intent: "email_changed", hot: true });
    expect(callOnHotReply).not.toHaveBeenCalled();
  });
});

describe("expleeClient", () => {
  it("exposes only get, and get only sends GET", async () => {
    const client = expleeClient("k", fakeExplee().fetchImpl);
    expect(Object.keys(client)).toEqual(["get"]);
    expect(Object.isFrozen(client)).toBe(true);
    const { fetchImpl, calls } = fakeExplee();
    await expleeClient("k", fetchImpl).get("/autogtm/campaigns", { project_id: 71 });
    expect(calls[0]).toMatchObject({ method: "GET", url: "/public/api/v1/autogtm/campaigns?project_id=71", key: "k" });
  });

  it("throws on a non-OK status without echoing the key", async () => {
    const { fetchImpl } = fakeExplee();
    await expect(expleeClient("secret-k", fetchImpl).get("/nope")).rejects.toThrow(/404/);
    await expect(expleeClient("secret-k", fetchImpl).get("/nope")).rejects.not.toThrow(/secret-k/);
  });
});

describe("getExpleeCreds", () => {
  it("finds the project from the key when no project id is stored", async () => {
    d.integrationCredential.findUnique.mockResolvedValue({ isActive: true, credentials: { apiKey: "k" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ projects: [{ id: 71 }] }), { status: 200 })));
    await expect(getExpleeCreds(1)).resolves.toEqual({ apiKey: "k", projectId: 71 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));
    await expect(getExpleeCreds(1)).resolves.toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("phoneFromReplies", () => {
  const msg = (type: string, body_text: string) => ({ id: "m", type, body_text });
  it("takes the number from the contact's own reply, never from our sent mail or quoted text", () => {
    expect(phoneFromReplies([msg("sent", "Hívjon: +36 30 111 1111"), msg("reply", "Januárban hívjon.\nÜdv, Teszt Elek\n06 20/222-2222")])).toBe("06 20/222-2222");
    expect(phoneFromReplies([msg("reply", "Rendben.\n\n2026. dec. 15. írta:\n> Hívjon: +36 30 111 1111")])).toBeNull();
    expect(phoneFromReplies([msg("sent", "+36 30 111 1111")])).toBeNull();
  });
  it("'ezt írta' in a sentence is not the head of a quoted mail", () => {
    expect(phoneFromReplies([msg("reply", "A kollégám ezt írta nekem tegnap, hívja őt.\n06 20/222-2222")])).toBe("06 20/222-2222");
    expect(phoneFromReplies([msg("reply", "Rendben.\nPéter <a@example.test> ezt írta (időpont: 2026. dec. 1., K,\n9:00):\nHívjon: +36 30 111 1111")])).toBeNull();
  });
});

describe("a reply with a bad address", () => {
  const withEmail = (email: string | null, phone: string | null = PROFILE.phone) => fakeExplee("hot_lead", true, (t) => ({ ...t, lead: { ...PROFILE, email, phone } }));
  it.each([
    ["two addresses in one field", "elek@pelda.example.test; iroda@pelda.example.test", "elek@pelda.example.test"],
    ["the first one unusable", "elek@, iroda@pelda.example.test", "iroda@pelda.example.test"],
    ["none usable, but a phone", "elek@", undefined],
  ])("%s: still a lead", async (_n, email, want) => {
    expect(await syncExplee(1, withEmail(email).fetchImpl)).toMatchObject({ created: 1, errors: 0 });
    expect(ingest.mock.calls[0][0].contact_email).toBe(want);
  });
  it("no way to reach them: reported with the Explee id and no personal data", async () => {
    expect(await syncExplee(1, withEmail(null, null).fetchImpl)).toMatchObject({ created: 0, skipped: 1, errors: 0 });
    expect(reportError).toHaveBeenCalledWith("explee.sync.refused", expect.any(Error), { campaignId: 5, personId: "p1" });
  });
});
