import { describe, it, expect, vi, beforeEach } from "vitest";

// Explee sync (PR A): replies from Explee become CRM leads, read-only against Explee,
// no outbound of any kind. Every fixture below is synthetic.
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/leads/lifecycle-sweep", () => ({ startLeadLifecycle: vi.fn().mockResolvedValue(undefined), startHeldReply: vi.fn().mockResolvedValue(null), reopenOnHotReply: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/leads/service", () => ({ changeLeadStatus: vi.fn().mockResolvedValue({ success: true, changed: true }) }));
vi.mock("@/lib/leads/intake-notify", () => ({ sendAutoReply: vi.fn(), sendLeadPing: vi.fn() }));
vi.mock("@/lib/leads/ingest", async (orig) => ({ ...(await orig<object>()), ingestLead: vi.fn() }));
vi.mock("@/lib/tenant-settings", () => ({ setTenantSettings: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/crypto", () => ({ decrypt: (v: string) => v.replace(/^enc:/, ""), isEncrypted: (v: string) => v.startsWith("enc:") }));
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({ ...(await import("@/lib/db")).db, $queryRaw: vi.fn() })),
    integrationCredential: { findUnique: vi.fn() },
    tenant: { findUnique: vi.fn() },
    user: { findFirst: vi.fn() },
    lead: { findFirst: vi.fn(), updateMany: vi.fn() },
    interaction: { createMany: vi.fn(), findMany: vi.fn(async () => []) },
    suppression: { upsert: vi.fn() },
    leadStatusHistory: { findFirst: vi.fn(async () => null) },
    person: { updateMany: vi.fn() },
    contact: { updateMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { runAutomations } from "@/lib/automations/engine";
import { startHeldReply, startLeadLifecycle } from "@/lib/leads/lifecycle-sweep";
import { changeLeadStatus } from "@/lib/leads/service";
import { sendAutoReply, sendLeadPing } from "@/lib/leads/intake-notify";
import { ingestLead } from "@/lib/leads/ingest";
import { setTenantSettings } from "@/lib/tenant-settings";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { expleeClient, getExpleeCreds } from "@/lib/integrations/explee";
import { isHot, readExplee } from "./reply-check";
import { syncExplee, EXPLEE_FIRST_SINCE, phoneFromReplies } from "./explee-sync";

type M = ReturnType<typeof vi.fn>;
const d = db as unknown as {
  integrationCredential: { findUnique: M }; tenant: { findUnique: M }; user: { findFirst: M };
  lead: { findFirst: M; updateMany: M }; interaction: { createMany: M }; suppression: { upsert: M };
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

beforeEach(() => {
  vi.clearAllMocks();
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
    d.lead.findFirst.mockResolvedValueOnce({ id: 501, customFields: { explee: { personId: "p1" } }, outcome: "open" });
    d.interaction.createMany.mockResolvedValue({ count: 0 });
    const res = await syncExplee(1, fakeExplee().fetchImpl);
    expect(ingest).not.toHaveBeenCalled();
    expect(res).toMatchObject({ created: 0, updated: 1, messages: 0 });
    expect(d.interaction.createMany.mock.calls[0][0]).toMatchObject({ skipDuplicates: true });
    expect(startLeadLifecycle).not.toHaveBeenCalled();
  });

  it("existing lead matched by e-mail gets the thread, no duplicate lead", async () => {
    d.lead.findFirst
      .mockResolvedValueOnce(null) // not by Explee key
      .mockResolvedValueOnce(null) // no open one
      .mockResolvedValueOnce({ id: 9, companyId: 3, contact: { personId: 4 }, customFields: { utm_source: "x" }, outcome: "open" });
    const res = await syncExplee(1, fakeExplee().fetchImpl);
    expect(ingest).not.toHaveBeenCalled();
    expect(res).toMatchObject({ created: 0, updated: 1 });
    for (const c of [1, 2]) expect(d.lead.findFirst.mock.calls[c][0].where).toMatchObject({ tenantId: 1, contact: { OR: [{ email: { equals: PROFILE.email, mode: "insensitive" } }, { person: { email: { equals: PROFILE.email, mode: "insensitive" } } }] } });
    expect(d.lead.findFirst.mock.calls[1][0].where).toMatchObject({ outcome: "open", convertedDealId: null });
    const im = d.interaction.createMany.mock.calls[0][0];
    expect(im.data.every((r: { leadId: number; companyId: number; personId: number }) => r.leadId === 9 && r.companyId === 3 && r.personId === 4)).toBe(true);
    const meta = d.lead.updateMany.mock.calls.map((c) => c[0].data.customFields).find(Boolean);
    expect(meta).toMatchObject({ utm_source: "x", explee: { personId: "p1", campaignId: 5 } });
  });

  it("negative reply: lead comes in, closed as lost, no call task, unsubscribe goes to suppression", async () => {
    await syncExplee(1, fakeExplee("unsubscribe").fetchImpl);
    expect(ingest).toHaveBeenCalledTimes(1);
    expect(changeLeadStatus).toHaveBeenCalledWith(501, "lost", expect.objectContaining({ tenantId: 1, actor: "agent" }),
      expect.objectContaining({ event: "lead_lost", lostReason: "no_need", fireAutomations: false }));
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(runAutomations).not.toHaveBeenCalled();
    expect(d.suppression.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId_email: { tenantId: 1, email: PROFILE.email } },
    }));
  });

  /** The thread with these replies in it, oldest first. */
  const replies = (...intents: string[]) => (t: ReturnType<typeof thread>) => ({
    ...t, messages: intents.map((intent, i) => ({ id: `r${i}`, type: "reply", subject: "Re", body_text: "Válasz", intent, ts: `2026-12-0${i + 1}T08:00:00Z` })),
  });

  it.each([["question"], ["auto_reply"], ["out_of_office"], ["hot_lead"], ["not_interested"]])("an unsubscribe with a newer %s after it is still suppressed, from the day they asked", async (later) => {
    expect(await syncExplee(1, fakeExplee(later, false, replies("unsubscribe", later)).fetchImpl)).toMatchObject({ errors: 0 });
    expect(d.suppression.upsert).toHaveBeenCalledTimes(1);
    expect(d.suppression.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId_email: { tenantId: 1, email: PROFILE.email } }, update: {},
      create: expect.objectContaining({ requestedAt: new Date("2026-12-01T08:00:00Z") }),
    }));
  });

  it("an unsubscribe and then a hot reply: they asked for the call, so it starts; the address stays suppressed", async () => {
    await syncExplee(1, fakeExplee("question", false, replies("unsubscribe", "hot_lead", "question")).fetchImpl);
    expect(startLeadLifecycle).toHaveBeenCalledWith(1, 501);
    expect(runAutomations).toHaveBeenCalledWith(expect.objectContaining({ skipActionTypes: OUTBOUND_ACTION_TYPES }));
    expect(d.suppression.upsert).toHaveBeenCalledTimes(1);
  });

  it.each([{ intent: "not_interested" }, { intent: "question", saidNo: true }])("a stored no (%o) gives way to a newer hot reply, also under a later neutral mail", async (explee) => {
    d.lead.findFirst.mockResolvedValueOnce({ id: 501, companyId: 11, contact: { personId: 12 }, customFields: { explee }, outcome: "open", convertedDealId: null });
    await syncExplee(1, fakeExplee("question", false, replies("not_interested", "hot_lead", "question")).fetchImpl);
    expect(startHeldReply).toHaveBeenCalledWith(1, 501, { userId: null, agentId: "explee" });
    expect(d.lead.updateMany.mock.calls.at(-1)![0].data.customFields.explee).toMatchObject({ hot: true, saidNo: false });
  });

  it("the latest word is no, over an older hot reply: closed, no call", async () => {
    await syncExplee(1, fakeExplee("not_interested", true, replies("hot_lead", "question")).fetchImpl);
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(changeLeadStatus).toHaveBeenCalledWith(501, "lost", expect.anything(), expect.anything());
  });

  it("not_interested: lost, but not suppressed", async () => {
    await syncExplee(1, fakeExplee("not_interested").fetchImpl);
    expect(changeLeadStatus).toHaveBeenCalledWith(501, "lost", expect.anything(), expect.objectContaining({ lostReason: "no_need" }));
    expect(d.suppression.upsert).not.toHaveBeenCalled();
    expect(startLeadLifecycle).not.toHaveBeenCalled();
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
    d.lead.findFirst
      .mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 9, companyId: 3, contact: { personId: 4 }, customFields: {}, outcome: "won", convertedDealId: 77 });
    await syncExplee(1, fakeExplee("not_interested").fetchImpl);
    expect(changeLeadStatus).not.toHaveBeenCalled();
    expect(d.interaction.createMany).toHaveBeenCalled();
  });

  it("a lost move the transition table refuses counts as an error, so the mark does not advance", async () => {
    vi.mocked(changeLeadStatus).mockResolvedValueOnce({ error: "Nem engedélyezett lépés" });
    const res = await syncExplee(1, fakeExplee("unsubscribe").fetchImpl);
    expect(res).toMatchObject({ errors: 1 });
    expect(d.suppression.upsert).toHaveBeenCalled(); // the unsubscribe is recorded first
    expect(setTenantSettings).not.toHaveBeenCalled();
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

  it("a failed contact keeps the last-sync time, so the next run retries it", async () => {
    ingest.mockRejectedValueOnce(new Error("boom"));
    const res = await syncExplee(1, fakeExplee().fetchImpl);
    expect(res).toMatchObject({ errors: 1 });
    expect(setTenantSettings).not.toHaveBeenCalled();
  });
});

describe("syncExplee: only a hot reply starts the call flow", () => {
  const savedMeta = () => d.lead.updateMany.mock.calls.map((c) => c[0].data.customFields).find(Boolean).explee;
  const existing = (explee: object) =>
    d.lead.findFirst.mockResolvedValueOnce({ id: 501, companyId: 11, contact: { personId: 12 }, customFields: { explee }, outcome: "open", convertedDealId: null });

  it.each(["email_changed", "recipient_gone", "question", "something_explee_adds_later"])("new reply with intent %s: saved with its thread, no call task, no automations, not closed", async (intent) => {
    const res = await syncExplee(1, fakeExplee(intent).fetchImpl);
    expect(res).toMatchObject({ created: 1, errors: 0 });
    expect(d.interaction.createMany).toHaveBeenCalled();
    expect(savedMeta()).toMatchObject({ intent, hot: false });
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(runAutomations).not.toHaveBeenCalled();
    expect(changeLeadStatus).not.toHaveBeenCalled();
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

  it("on the hot list but their last word is no: closed, not called", async () => {
    await syncExplee(1, fakeExplee("not_interested", true).fetchImpl);
    expect(startLeadLifecycle).not.toHaveBeenCalled();
    expect(changeLeadStatus).toHaveBeenCalledWith(501, "lost", expect.anything(), expect.anything());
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
    expect(startHeldReply).not.toHaveBeenCalled();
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
    expect(startHeldReply).toHaveBeenCalledWith(1, 501, { userId: null, agentId: "explee" });
    expect(vi.mocked(startHeldReply).mock.invocationCallOrder[0]).toBeLessThan(d.lead.updateMany.mock.invocationCallOrder[0]);
    expect(savedMeta()).toMatchObject({ intent: "hot_lead", hot: true });
  });

  it.each([{ intent: "hot_lead" }, { intent: "question", hot: true }])("a lead that was hot once stays hot when the next reply is something else (%o)", async (before) => {
    existing(before);
    await syncExplee(1, fakeExplee("email_changed").fetchImpl);
    expect(savedMeta()).toMatchObject({ intent: "email_changed", hot: true });
    expect(startHeldReply).not.toHaveBeenCalled();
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
