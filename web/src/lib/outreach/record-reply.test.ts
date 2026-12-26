// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { runAutomations } from "@/lib/automations/engine";
import { ingestLead } from "@/lib/leads/ingest";
import { threadKeyFor } from "./drafts";
import { recordDraftReply } from "./record-reply";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/leads/ingest", () => ({ ingestLead: vi.fn() }));
vi.mock("@/lib/leads/lifecycle-sweep", () => ({ startLeadLifecycle: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { emailDraft: { findFirst: vi.fn() }, $transaction: vi.fn() } }));

type M = ReturnType<typeof vi.fn>;
const mockDb = db as unknown as { emailDraft: { findFirst: M }; $transaction: M };
const mockIngestLead = ingestLead as unknown as M;
const mockRunAutomations = runAutomations as unknown as M;
const mockAudit = audit as unknown as M;

beforeEach(() => vi.clearAllMocks());

describe("recordDraftReply", () => {
  const ROW = {
    id: 1, tenantId: 1, companyId: 10, campaign: "cold-email-v0", status: "sent",
    toEmail: "prospect@x.com", threadKey: null, externalThreadId: null,
    company: { name: "Acme Kft." },
    person: { firstName: "Anna", lastName: "Kiss", email: null, phone: null },
  };

  it("a draft not in status 'sent' is refused", async () => {
    mockDb.emailDraft.findFirst.mockResolvedValue({ ...ROW, status: "draft" });
    const res = await recordDraftReply(1, { draftId: 1, replyType: "interested", appSlug: "crm-ui" });
    expect(res).toEqual({ ok: false, error: "Csak elküldött érintésre jöhet válasz" });
    expect(mockIngestLead).not.toHaveBeenCalled();
  });

  it("another draft of the same company+campaign already 'replied' is refused, ingestLead not called", async () => {
    mockDb.emailDraft.findFirst
      .mockResolvedValueOnce(ROW)
      .mockResolvedValueOnce({ id: 2 });
    const res = await recordDraftReply(1, { draftId: 1, replyType: "interested", appSlug: "crm-ui" });
    expect(res).toEqual({ ok: false, error: "Erre a megkeresésre már rögzítettünk választ" });
    expect(mockIngestLead).not.toHaveBeenCalled();
  });

  it("hands the stored name over in its two parts, so it is not guessed again, and never the dash", async () => {
    const ask = async (person: object) => {
      mockIngestLead.mockClear();
      mockDb.emailDraft.findFirst.mockResolvedValueOnce({ ...ROW, person: { ...ROW.person, ...person } }).mockResolvedValueOnce(null);
      mockIngestLead.mockResolvedValue({ leadId: 77, companyId: 10, personId: 5, deduped: false, tier: "B" });
      mockDb.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({}));
      await recordDraftReply(1, { draftId: 1, replyType: "interested", appSlug: "crm-ui" });
      return mockIngestLead.mock.calls[0];
    };
    const [, ctx] = await ask({ firstName: "Gábor", lastName: "László" });
    expect(ctx).toMatchObject({ personName: { firstName: "Gábor", lastName: "László" } });
    const [input] = await ask({ firstName: "Márton", lastName: "-" });
    expect(input.contact_name).toBe("Márton");
  });

  it("happy path: ingestLead called with the draft ctx and manual thread key, runAutomations called once", async () => {
    mockDb.emailDraft.findFirst
      .mockResolvedValueOnce(ROW)
      .mockResolvedValueOnce(null);
    mockIngestLead.mockResolvedValue({ leadId: 77, companyId: 10, personId: 5, deduped: false, tier: "B" });
    const tx = {};
    mockDb.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx));

    const res = await recordDraftReply(1, { draftId: 1, replyType: "interested", appSlug: "crm-ui" });

    expect(mockIngestLead).toHaveBeenCalledTimes(1);
    const [intakeData, ctx, passedTx] = mockIngestLead.mock.calls[0];
    expect(ctx).toEqual({ tenantId: 1, appSlug: "crm-ui", draftId: 1, personName: { firstName: "Anna", lastName: "Kiss" } });
    expect(passedTx).toBe(tx);
    const draftKey = threadKeyFor("cold-email-v0", 10);
    expect(intakeData.thread_key).toBe(`manual:${draftKey}`.toLowerCase());
    expect(mockRunAutomations).toHaveBeenCalledTimes(1);
    expect(res).toEqual({ ok: true, leadId: 77, deduped: false });
  });

  it("ingestLead returning deduped:true skips runAutomations and audit", async () => {
    mockDb.emailDraft.findFirst
      .mockResolvedValueOnce(ROW)
      .mockResolvedValueOnce(null);
    mockIngestLead.mockResolvedValue({ leadId: 77, companyId: 10, personId: 5, deduped: true, tier: null });
    mockDb.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({}));

    const res = await recordDraftReply(1, { draftId: 1, replyType: "interested", appSlug: "crm-ui" });
    expect(res).toEqual({ ok: true, leadId: 77, deduped: true });
    expect(mockRunAutomations).not.toHaveBeenCalled();
    expect(mockAudit).not.toHaveBeenCalled();
  });
});
