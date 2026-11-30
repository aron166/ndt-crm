import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashAppKey } from "@/lib/app-key-auth";

const dbm = vi.hoisted(() => ({
  appApiKey: { findUnique: vi.fn(), update: vi.fn() },
  person: { findFirst: vi.fn() },
  company: { findFirst: vi.fn() },
  lead: { findFirst: vi.fn() },
  interaction: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: dbm }));
const auditMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audit", () => ({ audit: auditMock }));

import { POST } from "./route";

let nextId = 3000;
function useKey(scopes: string | null, tenantId = 1) {
  const id = nextId++;
  dbm.appApiKey.findUnique.mockImplementation(async ({ where }: { where: { keyHash: string } }) =>
    where.keyHash === hashAppKey("helm_test") ? { id, tenantId, appSlug: "corvid", isActive: true, keyHash: hashAppKey("helm_test"), scopes } : null);
}
const post = (body: unknown, token: string | null = "helm_test") =>
  POST(new Request("http://x/api/activities", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }));

beforeEach(() => {
  for (const g of [dbm.person, dbm.company, dbm.lead, dbm.interaction]) Object.values(g).forEach((f) => f.mockReset());
  dbm.appApiKey.findUnique.mockReset();
  dbm.appApiKey.update.mockReset().mockReturnValue(Promise.resolve());
  auditMock.mockReset();
  dbm.person.findFirst.mockResolvedValue({ id: 5 });
  dbm.company.findFirst.mockResolvedValue({ id: 6 });
  dbm.lead.findFirst.mockResolvedValue({ id: 7, companyId: 9 });
  dbm.interaction.findFirst.mockResolvedValue(null);
  dbm.interaction.create.mockResolvedValue({ id: 42 });
  useKey("activities:write");
});

describe("POST /api/activities", () => {
  it("401 without a key or with a bad key", async () => {
    expect((await post({ type: "note", body: "x", person_id: 5 }, null)).status).toBe(401);
    expect((await post({ type: "note", body: "x", person_id: 5 }, "helm_bad")).status).toBe(401);
  });
  it("403 for another scope and for a legacy key", async () => {
    useKey("read");
    expect((await post({ type: "note", body: "x", person_id: 5 })).status).toBe(403);
    useKey(null);
    expect((await post({ type: "note", body: "x", person_id: 5 })).status).toBe(403);
    expect(dbm.interaction.create).not.toHaveBeenCalled();
  });
  it("400 without a target, with a bad type, and with extra fields", async () => {
    expect((await post({ type: "note", body: "x" })).status).toBe(400);
    expect((await post({ type: "call", body: "x", person_id: 5 })).status).toBe(400);
    expect((await post({ type: "note", body: "x", person_id: 5, evil: 1 })).status).toBe(400);
    expect((await post({ type: "note", body: "", person_id: 5 })).status).toBe(400);
    expect(dbm.interaction.create).not.toHaveBeenCalled();
  });
  it("404 when the person belongs to another tenant; lookup is scoped to the key's tenant; nothing written", async () => {
    useKey("activities:write", 3);
    dbm.person.findFirst.mockResolvedValue(null);
    const r = await post({ type: "note", body: "x", person_id: 5 });
    expect(r.status).toBe(404);
    expect(dbm.person.findFirst.mock.calls[0][0].where).toMatchObject({ id: 5, tenantId: 3, deletedAt: null });
    expect(dbm.interaction.create).not.toHaveBeenCalled();
  });
  it("maps email, reply and note to type + direction; actorAgentId is the appSlug; userId null; tenant of the key", async () => {
    useKey("activities:write", 4);
    const cases: [string, string, string | null][] = [["email", "email", "outbound"], ["reply", "email", "inbound"], ["note", "note", null]];
    for (const [t, type, direction] of cases) {
      dbm.interaction.create.mockClear();
      const r = await post({ type: t, body: "hello", company_id: 6 });
      expect(r.status).toBe(201);
      expect(await r.json()).toEqual({ ok: true, created: true, id: 42 });
      const data = dbm.interaction.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ tenantId: 4, type, direction, actorAgentId: "corvid", userId: null, companyId: 6, notes: "hello", callId: null });
    }
    expect(auditMock).toHaveBeenCalledWith("interaction", 42, "create", null, expect.any(Object), { tenantId: 4, actor: "agent", actorAgentId: "corvid" });
  });
  it("subject is prepended to the notes", async () => {
    await post({ type: "email", subject: "Hi", body: "Body", person_id: 5 });
    expect(dbm.interaction.create.mock.calls[0][0].data.notes).toBe("Hi\n\nBody");
  });
  it("lead_id fills company_id from the lead", async () => {
    await post({ type: "note", body: "x", lead_id: 7 });
    expect(dbm.interaction.create.mock.calls[0][0].data).toMatchObject({ leadId: 7, companyId: 9 });
  });
  it("repeat external_id answers 200 created:false and creates nothing", async () => {
    dbm.interaction.findFirst.mockResolvedValue({ id: 99 });
    const r = await post({ type: "note", body: "x", person_id: 5, external_id: "e1" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, created: false, id: 99 });
    expect(dbm.interaction.findFirst.mock.calls[0][0].where).toMatchObject({ tenantId: 1, callId: "corvid~act~e1" });
    expect(dbm.interaction.create).not.toHaveBeenCalled();
  });
  it("a fresh external_id is stored in callId", async () => {
    await post({ type: "note", body: "x", person_id: 5, external_id: "e2" });
    expect(dbm.interaction.create.mock.calls[0][0].data.callId).toBe("corvid~act~e2");
  });
  it("never updates or deletes an interaction", async () => {
    await post({ type: "note", body: "x", person_id: 5, external_id: "e3" });
    for (const f of ["update", "updateMany", "delete", "deleteMany"] as const) expect(dbm.interaction[f]).not.toHaveBeenCalled();
  });
});
