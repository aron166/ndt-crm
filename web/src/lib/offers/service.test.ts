import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { changeLeadStatus, type LeadCtx } from "@/lib/leads/service";
import { sendEmail } from "@/lib/integrations/resend";
import { createLeadOffer, sendLeadOffer, acceptLeadOffer } from "./service";
import { DEFAULT_OFFER_CONFIG } from "./offer";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/leads/service", () => ({ changeLeadStatus: vi.fn(), settleOrder: vi.fn().mockResolvedValue(null), LIFECYCLE_TASK_TAG: "w2_lifecycle", OFFER_OWED: "Ajánlat összeállítása és kiküldése", lockLead: vi.fn() }));
vi.mock("@/lib/leads/deal", () => ({ jobStart: vi.fn().mockResolvedValue(null), jobOffers: vi.fn().mockResolvedValue({ count: 1, out: { id: 42 }, draft: null }) }));
vi.mock("@/lib/integrations/resend", () => ({ sendEmail: vi.fn() }));
vi.mock("./pdf", () => ({ renderOfferPdf: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])) }));
vi.mock("@/lib/leads/actor-stamp", async (orig) => ({ ...(await orig<object>()), asActor: async (_: unknown, fn: (tx: unknown) => unknown) => fn((await import("@/lib/db")).db) }));
vi.mock("@/lib/db", () => ({
  db: {
    $executeRaw: vi.fn(),
    lead: { findFirst: vi.fn(), updateMany: vi.fn() },
    task: { updateMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
    tenant: { findUnique: vi.fn() },
    quote: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
    auditLog: { findMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const d = vi.mocked(db, true);
const change = vi.mocked(changeLeadStatus);
const send = vi.mocked(sendEmail);
const ctx = { tenantId: 1, actor: "user" } as unknown as LeadCtx;

const lead = (over: Record<string, unknown> = {}) => ({
  id: 7, status: "contacting", outcome: "open", companyId: 3, offerType: null,
  contact: { personId: 5 }, company: { name: "ZMT" }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  d.tenant.findUnique.mockResolvedValue({ settings: {} } as never);
  d.$transaction.mockImplementation((async (fn: (tx: unknown) => unknown) => fn(d)) as never);
  d.quote.findMany.mockResolvedValue([] as never);
  d.quote.create.mockResolvedValue({ id: 42 } as never);
  d.quote.updateMany.mockResolvedValue({ count: 1 } as never);
  d.auditLog.findMany.mockResolvedValue([] as never);
  d.auditLog.create.mockResolvedValue({ id: 1 } as never);
  change.mockResolvedValue({ success: true } as never);
});

describe("createLeadOffer", () => {
  it("moves no stage: one quote with template, meta, items", async () => {
    d.lead.findFirst.mockResolvedValue(lead() as never);
    const r = await createLeadOffer(7, { template: "demo" }, ctx);
    expect(r).toMatchObject({ success: true, quoteId: 42 });
    expect(change).not.toHaveBeenCalled();
    expect(d.quote.create).toHaveBeenCalledTimes(1);
    const data = d.quote.create.mock.calls[0][0].data as unknown as { template: string; meta: { template: string }; items: { create: unknown[] } };
    expect(data.template).toBe("demo");
    expect(data.meta.template).toBe("demo");
    expect(data.items.create).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
  });

  it("retries the quote number on a unique collision (Vanda #5)", async () => {
    d.lead.findFirst.mockResolvedValue(lead({ status: "qualified" }) as never);
    d.quote.create.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" })).mockResolvedValueOnce({ id: 43 } as never);
    expect(await createLeadOffer(7, { template: "demo" }, ctx)).toMatchObject({ success: true, quoteId: 43 });
    expect(d.quote.create).toHaveBeenCalledTimes(2);
  });

  it("refuses a closed lead and a lead without company", async () => {
    d.lead.findFirst.mockResolvedValue(lead({ outcome: "lost" }) as never);
    expect(await createLeadOffer(7, { template: "demo" }, ctx)).toHaveProperty("error");
    d.lead.findFirst.mockResolvedValue(lead({ companyId: null }) as never);
    expect(await createLeadOffer(7, { template: "demo" }, ctx)).toHaveProperty("error");
    expect(d.quote.create).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

const docQuote = (over: Record<string, unknown> = {}) => ({
  id: 42, quoteNumber: "AJ-2026-0001", title: "T", createdAt: new Date(), validUntil: null, currency: "HUF", vatRate: 27,
  meta: {
    template: "demo", intro: [], terms: [], acceptance: "x", validityDays: 30,
    issuer: { ...DEFAULT_OFFER_CONFIG.issuer, legalName: "Uphill Trade Kft.", brand: "BetonRadar", address: "addr", taxNumber: "123", companyRegNo: "13-09-233618" },
  },
  items: [{ description: "d", quantity: 1, unit: "alkalom", unitRate: 100000, amount: 100000 }],
  company: { name: "ZMT" }, person: null, ...over,
});
const sendRow = (email: string | null) => ({
  id: 42, status: "draft", template: "demo", leadId: 7, companyId: 3, personId: 5, validUntil: null as Date | null,
  lead: { status: "contacting", outcome: "open", customFields: {}, contact: { email, person: null } },
});

describe("sendLeadOffer", () => {
  it("refuses placeholders without sending", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("a@b.hu") as never).mockResolvedValueOnce(
      docQuote({ items: [{ description: "d", quantity: 1, unit: "x", unitRate: null, amount: null }] }) as never);
    expect(await sendLeadOffer(42, ctx)).toHaveProperty("error");
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses without a lead email", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow(null) as never);
    expect(await sendLeadOffer(42, ctx)).toHaveProperty("error");
    expect(send).not.toHaveBeenCalled();
  });

  it("sends one email with a base64 PDF and marks the quote sent", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: true } as never);
    const r = await sendLeadOffer(42, ctx);
    expect(r).toEqual({ success: true, to: "lead@x.hu" });
    expect(send).toHaveBeenCalledTimes(1);
    const arg = send.mock.calls[0][0];
    expect(arg.to).toBe("lead@x.hu");
    expect(arg.attachments?.[0].content).toBe(Buffer.from([1, 2, 3]).toString("base64"));
    expect(d.quote.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "sent" }) }));
  });

  it("a sent offer moves the lead: qualified, then offer_sent", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: true } as never);
    await sendLeadOffer(42, ctx);
    expect(change).toHaveBeenCalledTimes(2);
    expect(change).toHaveBeenNthCalledWith(1, 7, "qualified", ctx, { event: "call_qualified", offerType: "service", keepAgreed: true });
    expect(change).toHaveBeenNthCalledWith(2, 7, "offer_sent", ctx, { event: "offer_sent", offerType: "service", keepAgreed: true });
  });

  it("from qualified only offer_sent; already offer_sent moves nothing", async () => {
    const row = (st: string) => ({ ...sendRow("lead@x.hu"), lead: { ...sendRow("lead@x.hu").lead, status: st } });
    send.mockResolvedValue({ ok: true } as never);
    d.quote.findFirst.mockResolvedValueOnce(row("qualified") as never).mockResolvedValueOnce(docQuote() as never);
    await sendLeadOffer(42, ctx);
    expect(change).toHaveBeenCalledTimes(1);
    expect(change.mock.calls[0][1]).toBe("offer_sent");
    change.mockClear();
    d.quote.findFirst.mockResolvedValueOnce(row("offer_sent") as never).mockResolvedValueOnce(docQuote() as never);
    await sendLeadOffer(42, ctx);
    expect(change).not.toHaveBeenCalled();
  });

  it("a refused stage move after the mail went out is a warning, not a failed send", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: true } as never);
    change.mockResolvedValue({ error: "nem lehet" } as never);
    expect(await sendLeadOffer(42, ctx)).toMatchObject({ success: true, to: "lead@x.hu", warning: expect.stringContaining("nem lehet") });
  });

  it("the mail is out and the stage move breaks: still a sent offer, with a warning", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: true } as never);
    change.mockRejectedValueOnce(new Error("connection lost"));
    expect(await sendLeadOffer(42, ctx)).toMatchObject({ success: true, warning: expect.stringContaining("Elküldve") });
  });

  it("the mail is out but the lead could not follow, not even on a second try: a warning, never a failed send", async () => {
    d.quote.findFirst.mockResolvedValueOnce({ ...sendRow("lead@x.hu"), lead: { ...sendRow("lead@x.hu").lead, status: "offer_sent" } } as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: true } as never);
    d.lead.findFirst.mockRejectedValue(new Error("connection lost"));
    expect(await sendLeadOffer(42, ctx)).toMatchObject({ success: true, to: "lead@x.hu", warning: expect.stringContaining("Elküldve") });
    expect(send).toHaveBeenCalledTimes(1);
    expect(d.lead.findFirst).toHaveBeenCalledTimes(2);
    d.lead.findFirst.mockReset();
  });

  it("a failed send moves no stage", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: false, error: "Resend hiba" } as never);
    await sendLeadOffer(42, ctx);
    expect(change).not.toHaveBeenCalled();
  });

  it("a concurrent second click loses the claim and sends nothing (Vanda #6)", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    d.quote.updateMany.mockResolvedValueOnce({ count: 0 } as never);
    expect(await sendLeadOffer(42, ctx)).toEqual({ error: "Az ajánlat küldése már folyamatban van" });
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a lost lead and an expired offer (Vanda #6)", async () => {
    d.quote.findFirst.mockResolvedValueOnce({ ...sendRow("lead@x.hu"), lead: { outcome: "lost", customFields: {}, contact: { email: "lead@x.hu", person: null } } } as never);
    expect(await sendLeadOffer(42, ctx)).toEqual({ error: "Lezárt leadnek nem küldünk ajánlatot" });
    d.quote.findFirst.mockResolvedValueOnce({ ...sendRow("lead@x.hu"), validUntil: new Date(Date.now() - 86_400_000) } as never);
    expect(await sendLeadOffer(42, ctx)).toEqual({ error: "Az ajánlat lejárt: készíts újat" });
    expect(send).not.toHaveBeenCalled();
  });

  it("a missing company reg. no. or brand blocks the send (Vanda #1)", async () => {
    const q = docQuote();
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(
      { ...q, meta: { ...q.meta, issuer: { ...q.meta.issuer, companyRegNo: null } } } as never);
    expect(await sendLeadOffer(42, ctx)).toHaveProperty("error");
    expect(send).not.toHaveBeenCalled();
  });

  it("a tap after an error carries the same key; another address or a wanted resend gets a new one", async () => {
    const key = async (row: object, again = false) => {
      d.quote.findFirst.mockResolvedValueOnce(row as never).mockResolvedValueOnce(docQuote({ createdAt: new Date("2026-12-01") }) as never);
      await sendLeadOffer(42, ctx, { again });
      return send.mock.calls.at(-1)![0].idempotencyKey;
    };
    send.mockResolvedValueOnce({ ok: false, error: "Nem sikerült kapcsolódni a Resendhez." } as never);
    const first = await key({ ...sendRow("lead@x.hu"), sentAt: null });
    expect(first).toBeTruthy();
    send.mockResolvedValue({ ok: true } as never);
    expect(await key({ ...sendRow("lead@x.hu"), sentAt: null })).toBe(first);
    expect(await key({ ...sendRow("other@x.hu"), sentAt: null })).not.toBe(first);
    expect(await key({ ...sendRow("lead@x.hu"), status: "sent", sentAt: new Date() }, true)).not.toBe(first);
  });

  it("a send that is still running cannot be started again; one that died can, and a failure gives the draft back", async () => {
    const at = (minutes: number) => ({ ...sendRow("lead@x.hu"), status: "sending", sentAt: null, updatedAt: new Date(Date.now() - minutes * 60_000) });
    d.quote.findFirst.mockResolvedValueOnce(at(1) as never);
    expect(await sendLeadOffer(42, ctx)).toHaveProperty("error");
    expect(send).not.toHaveBeenCalled();
    d.quote.findFirst.mockResolvedValueOnce(at(11) as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: false, error: "x" } as never);
    await sendLeadOffer(42, ctx);
    expect(send).toHaveBeenCalledTimes(1);
    expect(d.quote.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { status: "draft" } }));
  });

  it("a failed send releases the claim", async () => {
    d.quote.findFirst.mockResolvedValueOnce(sendRow("lead@x.hu") as never).mockResolvedValueOnce(docQuote() as never);
    send.mockResolvedValue({ ok: false, error: "Resend hiba" } as never);
    expect(await sendLeadOffer(42, ctx)).toEqual({ error: "Resend hiba" });
    expect(d.quote.updateMany).toHaveBeenLastCalledWith({ where: { id: 42, tenantId: 1, status: "sending" }, data: { status: "draft" } });
  });
});

describe("acceptLeadOffer", () => {
  const row = (status: string, leadStatus = "offer_sent") => ({ id: 42, status, leadId: 7, lead: { status: leadStatus } });

  it("moves to ordered with offer_accepted, naming the offer: the lead's own transaction accepts it", async () => {
    d.quote.findFirst.mockResolvedValue(row("sent") as never);
    expect(await acceptLeadOffer(42, ctx)).toEqual({ success: true });
    expect(change).toHaveBeenCalledWith(7, "ordered", ctx, { event: "offer_accepted", acceptQuoteId: 42 });
    expect(d.quote.updateMany).not.toHaveBeenCalled();
  });

  it("uses order_placed after a demo", async () => {
    d.quote.findFirst.mockResolvedValue(row("sent", "demo_done") as never);
    await acceptLeadOffer(42, ctx);
    expect(change).toHaveBeenCalledWith(7, "ordered", ctx, { event: "order_placed", acceptQuoteId: 42 });
  });

  it("a draft (never sent) offer cannot be accepted (Vanda #9)", async () => {
    d.quote.findFirst.mockResolvedValue(row("draft") as never);
    expect(await acceptLeadOffer(42, ctx)).toEqual({ error: "Csak kiküldött ajánlat fogadható el" });
    expect(change).not.toHaveBeenCalled();
  });

  it("a retry with the lead already ordered only finishes the quote (Vanda #9)", async () => {
    d.quote.findFirst.mockResolvedValue(row("sent", "ordered") as never);
    expect(await acceptLeadOffer(42, ctx)).toEqual({ success: true });
    expect(change).not.toHaveBeenCalled();
    expect(d.quote.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "accepted" }) }));
  });

  it("is idempotent for an accepted quote", async () => {
    d.quote.findFirst.mockResolvedValue(row("accepted", "ordered") as never);
    expect(await acceptLeadOffer(42, ctx)).toEqual({ success: true });
    expect(change).not.toHaveBeenCalled();
    expect(d.quote.updateMany).not.toHaveBeenCalled();
  });
});
