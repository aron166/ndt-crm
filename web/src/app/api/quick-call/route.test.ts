import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getActor: vi.fn(), logLeadCall: vi.fn(), logPastCall: vi.fn() }));
vi.mock("@/lib/actor", () => ({ getActor: m.getActor, NOT_A_CRM_USER: "Nem CRM felhasználó" }));
vi.mock("@/app/actions/leads", () => ({ logLeadCall: m.logLeadCall }));
vi.mock("@/app/actions/past-calls", () => ({ logPastCall: m.logPastCall }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));

import { isServiceApiPath } from "@/proxy";
import { POST } from "./route";

const post = (body: unknown, type = "application/json") =>
  POST(new Request("https://x/api/quick-call", { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }));
const LEAD = { kind: "lead", leadId: 7, outcome: "no_answer", note: "Nem vette fel" };
const PAST = { kind: "past", companyId: 3, contactId: null, outcome: "reached" };

beforeEach(() => {
  vi.clearAllMocks();
  m.getActor.mockResolvedValue({ userId: 5, email: null });
  m.logLeadCall.mockResolvedValue({ success: true, interactionId: 1 });
  m.logPastCall.mockResolvedValue({ success: true, leadId: null, suppressed: false, keptLeadId: null });
});

describe("POST /api/quick-call", () => {
  it("saves a tap on the lead page and one on Régi ügyfelek through their own writers", async () => {
    const a = await post(LEAD);
    expect([a.status, await a.json()]).toEqual([200, { success: true, interactionId: 1 }]);
    expect(m.logLeadCall).toHaveBeenCalledExactlyOnceWith(7, { outcome: "no_answer", note: "Nem vette fel" });
    expect((await post(PAST)).status).toBe(200);
    expect(m.logPastCall).toHaveBeenCalledExactlyOnceWith({ companyId: 3, contactId: null, outcome: "reached" });
  });

  it("hands on the id of the tap, so the writer knows a repeat", async () => {
    const tapId = "0b7c2c1e-52b5-4c56-9a3e-0c6f5b0f6a11";
    await post({ ...LEAD, tapId });
    expect(m.logLeadCall).toHaveBeenCalledExactlyOnceWith(7, { outcome: "no_answer", note: "Nem vette fel", tapId });
    expect((await post({ ...LEAD, tapId: "1" })).status).toBe(400);
  });

  it("only for a CRM user, and never on the list of paths the session gate skips", async () => {
    m.getActor.mockResolvedValue({ userId: null, email: null });
    expect((await post(LEAD)).status).toBe(403);
    expect((await post(PAST)).status).toBe(403);
    expect(m.logLeadCall).not.toHaveBeenCalled();
    expect(m.logPastCall).not.toHaveBeenCalled();
    expect(isServiceApiPath("/api/quick-call")).toBe(false);
  });

  it.each([
    ["a result that is not one tap", { ...LEAD, outcome: "offer_accepted" }],
    ["a new job, which opens a lead", { ...PAST, outcome: "work" }],
    ["no lead", { ...LEAD, leadId: "7" }],
    ["no JSON", "{"],
  ])("refuses %s", async (_n, body) => {
    expect((await post(body)).status).toBe(400);
    expect(m.logLeadCall).not.toHaveBeenCalled();
    expect(m.logPastCall).not.toHaveBeenCalled();
  });

  it("refuses what a form on another site can send", async () => {
    expect((await post(LEAD, "text/plain")).status).toBe(415);
    expect(m.logLeadCall).not.toHaveBeenCalled();
  });

  it("a refusal and a failure come back as an error, never as saved", async () => {
    m.logLeadCall.mockResolvedValueOnce({ error: "Lead nem található" });
    const refused = await post(LEAD);
    expect([refused.status, await refused.json()]).toEqual([422, { error: "Lead nem található" }]);
    m.logLeadCall.mockRejectedValueOnce(new Error("db down"));
    const broken = await post(LEAD);
    expect(broken.status).toBe(500);
    expect(await broken.json()).toHaveProperty("error");
  });
});
