import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import type { LeadCtx } from "@/lib/leads/service";
import { loadOfferPdfDoc } from "@/lib/offers/service";
import { createOrderDocument, signOffWork } from "./service";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/leads/service", () => ({ changeLeadStatus: vi.fn() }));
vi.mock("@/lib/offers/service", () => ({ loadOfferPdfDoc: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    tenant: { findUnique: vi.fn() },
    quote: { findFirst: vi.fn() },
    work: { findFirst: vi.fn() },
    leadDocument: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const d = vi.mocked(db, true);
const ctx = { tenantId: 1, userId: 9, actor: "user" } as unknown as LeadCtx;

const offer = {
  quoteNumber: "AJ-2026-0012", title: "T", vatRate: 27,
  totals: { net: 1, vat: 0, gross: 1, complete: true },
  customer: { company: null, contactName: null, email: null, phone: null },
  lines: [], meta: { issuer: { name: "K" } },
};
const input = { signerName: "Kiss Anna", signature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", doneScope: "Kész a munka" };

beforeEach(() => {
  vi.clearAllMocks();
  d.$transaction.mockImplementation((async (fn: (tx: unknown) => unknown) => fn(d)) as never);
  d.leadDocument.findFirst.mockResolvedValue(null as never);
  d.leadDocument.findMany.mockResolvedValue([] as never);
  d.leadDocument.create.mockResolvedValue({ id: 100, number: "X-1" } as never);
  d.tenant.findUnique.mockResolvedValue({ settings: {} } as never);
});

describe("createOrderDocument", () => {
  it("returns the existing document without creating", async () => {
    d.leadDocument.findFirst.mockResolvedValue({ id: 5, number: "MR-2026-0001" } as never);
    expect(await createOrderDocument(42, ctx)).toEqual({ success: true, documentId: 5, number: "MR-2026-0001" });
    expect(d.leadDocument.create).not.toHaveBeenCalled();
  });
  it("refuses a quote that is not accepted", async () => {
    d.quote.findFirst.mockResolvedValue(null as never);
    expect(await createOrderDocument(42, ctx)).toEqual({ error: "An order form is only made from an accepted offer" });
    expect(d.leadDocument.create).not.toHaveBeenCalled();
  });
  it("creates one order document with quoteId", async () => {
    d.quote.findFirst.mockResolvedValue({ leadId: 7, acceptedAt: new Date() } as never);
    vi.mocked(loadOfferPdfDoc).mockResolvedValue(offer as never);
    const r = await createOrderDocument(42, ctx);
    expect(r).toMatchObject({ success: true, documentId: 100 });
    expect(d.leadDocument.create).toHaveBeenCalledTimes(1);
    expect(d.leadDocument.create.mock.calls[0][0].data).toMatchObject({ quoteId: 42, kind: "order", leadId: 7, tenantId: 1 });
  });
  it("retries the number on P2002 then succeeds", async () => {
    d.quote.findFirst.mockResolvedValue({ leadId: 7, acceptedAt: new Date() } as never);
    vi.mocked(loadOfferPdfDoc).mockResolvedValue(offer as never);
    d.leadDocument.create
      .mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }))
      .mockResolvedValueOnce({ id: 101, number: "MR-2026-0002" } as never);
    expect(await createOrderDocument(42, ctx)).toMatchObject({ success: true, documentId: 101 });
    expect(d.leadDocument.create).toHaveBeenCalledTimes(2);
  });
});

describe("signOffWork", () => {
  it("refuses a sheet without a name, or a signer who is not a person of ours, before any read or write", async () => {
    expect(await signOffWork(7, { ...input, signerName: "" }, ctx)).toEqual({ error: "Enter the signer's name" });
    expect(await signOffWork(7, input, { ...ctx, actor: "agent", userId: null })).toHaveProperty("error");
    expect(d.work.findFirst).not.toHaveBeenCalled();
    expect(d.$transaction).not.toHaveBeenCalled();
  });
  it("a job of another business is not found", async () => {
    d.work.findFirst.mockResolvedValue(null as never);
    expect(await signOffWork(7, input, ctx)).toEqual({ error: "Job not found" });
    expect(d.work.findFirst.mock.calls[0][0]?.where).toEqual({ id: 7, tenantId: 1 });
  });
}); // the signing itself: src/test/actions/work.integration.test.ts
