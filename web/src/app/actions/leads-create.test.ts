import { describe, it, expect, vi, beforeEach } from "vitest";

// Manual lead entry (createLead): a CRM user records a lead by hand (a phone call to Péter).
// It must run the SAME ingest as POST /api/leads, never mail or ping anyone, and stay tenant-scoped.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/actor", () => ({ userLeadCtx: vi.fn() }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/leads/lifecycle-sweep", () => ({ startLeadLifecycle: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/leads/intake-notify", () => ({ sendAutoReply: vi.fn(), sendLeadPing: vi.fn() }));
vi.mock("@/lib/leads/form-alert", () => ({ sendFormAlert: vi.fn() }));
vi.mock("@/lib/leads/intro", () => ({ sendIntroMaterial: vi.fn() }));
vi.mock("@/lib/leads/ingest", async (orig) => ({ ...(await orig<object>()), ingestLead: vi.fn() }));
vi.mock("@/app/actions/companies", () => ({ deleteCompany: vi.fn() }));
vi.mock("@/app/actions/persons", () => ({ deletePerson: vi.fn() }));
vi.mock("@/lib/leads/actor-stamp", async (orig) => ({ ...(await orig<object>()), asActor: async (_: unknown, fn: (tx: unknown) => unknown) => fn((await import("@/lib/db")).db) }));
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({ tx: true })),
    lead: { findFirst: vi.fn(), updateMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { userLeadCtx } from "@/lib/actor";
import { runAutomations } from "@/lib/automations/engine";
import { startLeadLifecycle } from "@/lib/leads/lifecycle-sweep";
import { sendAutoReply, sendLeadPing } from "@/lib/leads/intake-notify";
import { sendFormAlert } from "@/lib/leads/form-alert";
import { sendIntroMaterial } from "@/lib/leads/intro";
import { ingestLead } from "@/lib/leads/ingest";
import { createLead } from "./leads";

type M = ReturnType<typeof vi.fn>;
const leadFind = (db as unknown as { lead: { findFirst: M } }).lead.findFirst;
const ingest = ingestLead as unknown as M;
const leadUpdate = (db as unknown as { lead: { updateMany: M } }).lead.updateMany;
const queryRaw = (db as unknown as { $queryRaw: M }).$queryRaw;
/** The bound values of the tagged-template raw phone lookup. */
const rawValues = () => queryRaw.mock.calls[0].slice(1);

beforeEach(() => {
  vi.clearAllMocks();
  (userLeadCtx as unknown as M).mockResolvedValue({ tenantId: 1, userId: 7, actor: "user" });
  leadFind.mockResolvedValue(null);
  queryRaw.mockResolvedValue([]);
  leadUpdate.mockResolvedValue({ count: 1 });
  ingest.mockResolvedValue({
    leadId: 501, deduped: false, draftId: null, tier: null, companyId: 11, personId: 12,
    companyReused: false, personReused: false,
  });
});

const BASE = { name: "Teszt Elek", source: "telefon" as const };

describe("createLead (manual entry)", () => {
  it("phone only: ingests through ingestLead with channel manual, tenant 1, and no company made up", async () => {
    const res = await createLead({ ...BASE, phone: "+36 1 000 0000" });
    expect(res).toMatchObject({ success: true, leadId: 501, duplicateOf: null });
    expect(ingest).toHaveBeenCalledTimes(1);
    const [input, ctx] = ingest.mock.calls[0];
    expect(ctx).toEqual({ tenantId: 1, appSlug: "ndt-crm", userId: 7 });
    expect(input).toMatchObject({
      contact_name: "Teszt Elek", contact_phone: "+36 1 000 0000", channel: "manual", source: "telefon",
    });
    expect(input.contact_email).toBeUndefined();
    // No company typed: ingest makes none of a name that starts like this, the opportunity is theirs.
    expect(input.company_name).toBe("(érdeklődő) Teszt Elek (+36 1 000 0000)");
  });

  it("email only: ingests with the email and the typed company and note", async () => {
    const res = await createLead({ ...BASE, email: "teszt@example.invalid", company: "Példa Kft.", note: "Ajánlatot kér", source: "e-mail" });
    expect(res).toMatchObject({ success: true, leadId: 501 });
    expect(ingest.mock.calls[0][0]).toMatchObject({
      contact_email: "teszt@example.invalid", company_name: "Példa Kft.", message: "Ajánlatot kér", source: "e-mail",
    });
  });

  it("neither phone nor email: rejected, nothing written", async () => {
    const res = await createLead({ ...BASE, phone: " ", email: "" });
    expect(res).toHaveProperty("error");
    expect(ingest).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("no name: rejected", async () => {
    const res = await createLead({ ...BASE, name: "  ", phone: "+36 1 000 0000" });
    expect(res).toHaveProperty("error");
    expect(ingest).not.toHaveBeenCalled();
  });

  it("duplicate phone across formats (+36 vs 06): the existing lead is reported (Vanda #221-2)", async () => {
    queryRaw.mockResolvedValue([{ id: 43 }]);
    const res = await createLead({ ...BASE, phone: "06 30 123 4567" });
    expect(res).toMatchObject({ success: true, duplicateOf: 43 });
    expect(rawValues()).toEqual([1, "301234567"]);
    queryRaw.mockClear();
    await createLead({ ...BASE, phone: "+36 30 123 4567" });
    expect(rawValues()).toEqual([1, "301234567"]);
  });

  it("the entering user owns the lead (before the SLA task) and is in the audit log (Vanda #221-1, #221-7)", async () => {
    await createLead({ ...BASE, phone: "+36 1 000 0000" });
    expect(leadUpdate).toHaveBeenCalledWith({ where: { id: 501, tenantId: 1 }, data: { assignedToId: 7 } });
    expect(leadUpdate.mock.invocationCallOrder[0]).toBeLessThan((startLeadLifecycle as unknown as M).mock.invocationCallOrder[0]);
    expect(audit).toHaveBeenCalledWith("lead", 501, "update", expect.anything(), expect.objectContaining({ assignedToId: 7, enteredByUserId: 7, channel: "manual" }));
  });

  it("blank source falls back to telefon", async () => {
    const res = await createLead({ ...BASE, phone: "+36 1 000 0000", source: "" as never });
    expect(res).toMatchObject({ success: true });
    expect(ingest.mock.calls[0][0].source).toBe("telefon");
  });

  it("duplicate email: still created as ingest does, and the existing lead is reported", async () => {
    leadFind.mockResolvedValue({ id: 42 });
    ingest.mockResolvedValue({
      leadId: 502, deduped: false, draftId: null, tier: null, companyId: 11, personId: 12,
      companyReused: true, personReused: true,
    });
    const res = await createLead({ ...BASE, phone: "+36 1 000 0000", email: "teszt@example.invalid" });
    expect(res).toMatchObject({ success: true, leadId: 502, duplicateOf: 42, personReused: true });
    const where = leadFind.mock.calls[0][0].where;
    expect(where.tenantId).toBe(1);
    // On the contact of a company, or on the person when there is none.
    const email = { equals: "teszt@example.invalid", mode: "insensitive" };
    expect(where.OR).toEqual([{ contact: { email } }, { people: { some: { isMain: true, person: { email } } } }]);
  });

  it("never sends: no auto reply, no intro, no form alert, no ping; outbound automations skipped", async () => {
    await createLead({ ...BASE, phone: "+36 1 000 0000", email: "teszt@example.invalid" });
    expect(sendAutoReply).not.toHaveBeenCalled();
    expect(sendLeadPing).not.toHaveBeenCalled();
    expect(sendFormAlert).not.toHaveBeenCalled();
    expect(sendIntroMaterial).not.toHaveBeenCalled();
    expect(ingest.mock.calls[0][0].send_intro).toBeUndefined();
    // Internal effects of the intake run as for the API: SLA lifecycle + task automations.
    expect(startLeadLifecycle).toHaveBeenCalledWith(1, 501);
    expect(runAutomations).toHaveBeenCalledWith(expect.objectContaining({
      type: "lead_created", tenantId: 1, leadId: 501,
      skipActionTypes: expect.arrayContaining(["send_email", "webhook_out"]),
    }));
  });

  it("not a CRM user: denied, no read and no write in any tenant", async () => {
    (userLeadCtx as unknown as M).mockResolvedValue({ error: "Nincs jogosultság" });
    const res = await createLead({ ...BASE, phone: "+36 1 000 0000" });
    expect(res).toEqual({ error: "Nincs jogosultság" });
    expect(leadFind).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
    expect(ingest).not.toHaveBeenCalled();
    expect(runAutomations).not.toHaveBeenCalled();
  });

  it("tenant comes from the server, never from the input", async () => {
    await createLead({ ...BASE, phone: "+36 1 000 0000", tenantId: 2 } as never);
    expect(ingest.mock.calls[0][1].tenantId).toBe(1);
    expect(rawValues()[0]).toBe(1);
  });
});
