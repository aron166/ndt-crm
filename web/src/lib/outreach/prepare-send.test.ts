// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { EmailDraft } from "@prisma/client";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/integrations/resend";
import { SUPPRESSED_ERROR } from "@/lib/suppression";
import { deliverClaimedDraft, prepareDraftSend } from "./send-draft";

// The two halves of a send together, with the real recipient, suppression and unsubscribe code.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/integrations/resend", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/integrations/mailbox", () => ({ sendViaMailbox: vi.fn() }));
// Who must not be mailed has its own real-database test (scheduled-send.integration).
vi.mock("@/lib/leads/do-not-call", () => ({ findDoNotCallCompanies: async () => new Set() }));
vi.mock("@/lib/outreach/template", () => ({ gateDraft: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("@/lib/campaigns/service", () => ({ campaignSendBlock: vi.fn().mockResolvedValue(null), advanceOnSent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/outreach/schedule", () => ({ scheduleNextTouch: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    emailDraft: { update: vi.fn() },
    tenant: { findUnique: vi.fn() },
    contact: { findFirst: vi.fn() },
    suppression: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const m = db as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & { $transaction: ReturnType<typeof vi.fn> };
const send = sendEmail as unknown as ReturnType<typeof vi.fn>;
const txUpdate = vi.fn();
const row = { id: 12, status: "approved", campaign: "bp", step: 1, subject: "S", body: "B", companyId: 4, personId: 5, threadKey: null, toEmail: "Kinga@Ceg.hu" } as unknown as EmailDraft;

async function sendRow(r: EmailDraft) {
  const prep = await prepareDraftSend(1, r);
  if (!prep.ok) return prep;
  return deliverClaimedDraft(1, r, prep, { userId: null, appSlug: "scheduler" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ENCRYPTION_KEY", "ab".repeat(32));
  m.suppression.findMany.mockResolvedValue([]);
  m.tenant.findUnique.mockResolvedValue({ settings: { outreachFooter: "Leiratkozás: válaszoljon" } });
  m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({ emailDraft: { update: txUpdate } }));
  send.mockResolvedValue({ ok: true, id: "re_1" });
});
afterEach(() => vi.unstubAllEnvs());

describe("sending an approved draft", () => {
  it("passes unsubscribe headers and the idempotency key, and stores toEmail", async () => {
    expect(await sendRow(row)).toEqual({ ok: true });
    const arg = send.mock.calls[0][0];
    expect(arg.idempotencyKey).toMatch(/^draft-12-[0-9a-f]{16}$/);
    expect(arg.headers["List-Unsubscribe"]).toMatch(/^<.*\/api\/outreach\/unsubscribe\?d=.+&s=.+>$/);
    expect(arg.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(txUpdate.mock.calls[0][0].data.toEmail).toBe("Kinga@Ceg.hu");
  });

  it("an edited retry gets a different idempotency key (Vanda #196-1)", async () => {
    await sendRow(row);
    await sendRow({ ...row, body: "B edited" });
    expect(send.mock.calls[0][0].idempotencyKey).not.toBe(send.mock.calls[1][0].idempotencyKey);
  });

  it("refuses when ENCRYPTION_KEY is missing", async () => {
    vi.stubEnv("ENCRYPTION_KEY", "");
    expect((await prepareDraftSend(1, row)).ok).toBe(false);
  });

  it("refuses without an unsubscribe footer", async () => {
    m.tenant.findUnique.mockResolvedValue({ settings: {} });
    expect((await prepareDraftSend(1, row)).ok).toBe(false);
  });

  it("refuses a suppressed address, also when it comes from the person", async () => {
    m.suppression.findMany.mockResolvedValue([{ email: null, domain: "tilos.hu" }]);
    expect(await prepareDraftSend(1, { ...row, toEmail: "X@Iroda.Tilos.hu" })).toEqual({ ok: false, error: SUPPRESSED_ERROR });
    m.contact.findFirst.mockResolvedValue({ email: null, person: { email: "nem@tilos.hu" } });
    expect(await prepareDraftSend(1, { ...row, toEmail: null })).toEqual({ ok: false, error: SUPPRESSED_ERROR });
    expect(await prepareDraftSend(1, { ...row, toEmail: "x@ok.hu" })).toMatchObject({ ok: true, to: "x@ok.hu" });
  });
});
