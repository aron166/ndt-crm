import { describe, it, expect, vi, beforeEach } from "vitest";

// Visszahívás (PR B): a callback is a task with context; a Google event follows it only when
// the assignee connected a calendar, and a calendar failure never loses the task. Synthetic data.
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/booking/queries", () => ({ resolveDemoHost: vi.fn().mockResolvedValue(42) }));
vi.mock("@/lib/crypto", () => ({
  encrypt: (v: string) => `enc:${v}`, decrypt: (v: string) => v.replace(/^enc:/, ""), isEncrypted: (v: string) => v.startsWith("enc:"),
}));
vi.mock("./service", () => ({ LIFECYCLE_TASK_TAG: "w2_lifecycle" }));
vi.mock("@/lib/leads/actor-stamp", async (orig) => ({ ...(await orig<object>()), asActor: async (_: unknown, fn: (tx: unknown) => unknown) => fn((await import("@/lib/db")).db) }));
vi.mock("@/lib/db", () => ({
  db: {
    lead: { findFirst: vi.fn(), updateMany: vi.fn() },
    interaction: { findFirst: vi.fn() },
    task: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    integrationCredential: { findUnique: vi.fn() },
    $executeRaw: vi.fn(),
    leadProposal: { findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 0 })) },
  },
}));

import { db } from "@/lib/db";
import { scheduleCallback } from "./callback";
import {
  syncCallbackEvent, removeCallbackEvent, syncLeadCallbackEvents, connectWithCode, disconnectCalendar, CALLBACK_TAG,
} from "@/lib/integrations/google-calendar";

type M = ReturnType<typeof vi.fn>;
const d = db as unknown as {
  lead: { findFirst: M; updateMany: M }; interaction: { findFirst: M };
  task: { findFirst: M; findMany: M; create: M; updateMany: M }; integrationCredential: { findUnique: M }; $executeRaw: M;
};

const LEAD = {
  id: 7, companyId: 3, assignedToId: null, serviceInterest: "Födémvizsgálat", message: null, customFields: null,
  company: { name: "Példa Kft." },
  contact: { personId: 4, phone: "+36 1 000 0000", email: null, person: { firstName: "Elek", lastName: "Teszt", phone: null } },
};

/** The task row as the DB holds it, mutated by create/updateMany, so syncCallbackEvent reads what was written. */
let row: Record<string, unknown> | null;
function googleFake(opts: { fail?: boolean } = {}) {
  const calls: { url: string; method: string; body?: string }[] = [];
  const f = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body != null ? String(init.body) : undefined });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "at-1" });
    if (opts.fail) return new Response("boom", { status: 500 });
    if (init?.method === "POST") return Response.json({ id: "ev1" });
    return new Response(null, { status: init?.method === "DELETE" ? 204 : 200 });
  });
  return { fetchImpl: f as unknown as typeof fetch, calls };
}
const connected = (yes: boolean) => d.integrationCredential.findUnique.mockResolvedValue({
  isActive: true, credentials: { clientId: "enc:cid", clientSecret: "enc:sec", ...(yes ? { "user:42": "enc:refresh-1" } : {}) },
});

beforeEach(() => {
  vi.clearAllMocks();
  row = null;
  d.lead.findFirst.mockResolvedValue(LEAD);
  d.interaction.findFirst.mockResolvedValue({ notes: "Árajánlatot kért a jövő hétre", occurredAt: new Date("2026-12-10T10:00:00Z"), type: "call" });
  d.task.findFirst.mockImplementation(async (a: { where: { id?: number } }) => (a.where.id != null ? row : null));
  d.task.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => { row = { id: 900, ...data }; return { id: 900 }; });
  d.task.updateMany.mockImplementation(async ({ where, data }: { where: { setMembership?: { has?: string } }; data: Record<string, unknown> }) => {
    if (where.setMembership?.has === "w2_lifecycle") { slaCancelled.push(data); return { count: 1 }; } // the automatic first-call task, not `row`
    row = { ...row!, ...data }; return { count: 1 };
  });
  slaCancelled.length = 0;
  connected(true);
});

const slaCancelled: Record<string, unknown>[] = [];
const input = { date: "2099-12-20", time: "10:30", note: "Kérdezze meg a határidőt" };

describe("scheduleCallback", () => {
  it("creates a call task on the lead with the context, assigned to the owner (default Péter)", async () => {
    connected(false);
    const res = await scheduleCallback(1, 7, input, googleFake().fetchImpl);
    expect(res).toMatchObject({ taskId: 900, warning: null });
    const data = d.task.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ tenantId: 1, leadId: 7, companyId: 3, personId: 4, assignedToId: 42, type: "call", status: "created" });
    expect(data.setMembership).toContain(CALLBACK_TAG);
    expect(data.dueDate.toISOString()).toBe("2099-12-20T09:30:00.000Z"); // 10:30 Budapest, winter time
    for (const s of ["Teszt Elek", "Példa Kft.", "+36 1 000 0000", "Födémvizsgálat", "Árajánlatot kért", "Kérdezze meg a határidőt", "/leads/7"]) {
      expect(data.description).toContain(s);
    }
  });

  it("replaces the automatic first-call task: cancels it and points the lead at the asked date", async () => {
    await scheduleCallback(1, 7, input, googleFake().fetchImpl);
    expect(slaCancelled).toEqual([{ status: "cancelled" }]);
    expect(d.lead.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { nextAction: "Ütemezett hívás", nextDue: new Date("2099-12-20T09:30:00.000Z") } }));
  });

  it("no connected calendar: no Google call at all, no warning", async () => {
    connected(false);
    const { fetchImpl, calls } = googleFake();
    const res = await scheduleCallback(1, 7, input, fetchImpl);
    expect(res).toMatchObject({ warning: null });
    expect(calls).toHaveLength(0);
  });

  it("owner has no calendar: the event goes to the scheduler's calendar and stays there on reschedule", async () => {
    d.integrationCredential.findUnique.mockResolvedValue({
      isActive: true, credentials: { clientId: "enc:cid", clientSecret: "enc:sec", "user:7": "enc:refresh-7" },
    });
    const { fetchImpl, calls } = googleFake();
    await scheduleCallback(1, 7, input, fetchImpl, 7);
    expect(row!.setMembership).toContain("gcal:7:ev1");
    d.task.findFirst.mockImplementation(async () => row); // the open callback now exists
    await scheduleCallback(1, 7, { date: "2099-12-21", time: "09:00", note: "" }, fetchImpl, null);
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
    expect(row!.setMembership).toContain("gcal:7:ev1");
  });

  it("connected: creates a 30 min event with 1 day and 15 min popups, stores the event id on the task", async () => {
    const { fetchImpl, calls } = googleFake();
    await scheduleCallback(1, 7, input, fetchImpl);
    const create = calls.find((c) => c.method === "POST" && c.url.includes("/calendars/primary/events"));
    const ev = JSON.parse(create!.body!);
    expect(ev.start.dateTime).toBe("2099-12-20T09:30:00.000Z");
    expect(ev.end.dateTime).toBe("2099-12-20T10:00:00.000Z");
    expect(ev.reminders).toEqual({ useDefault: false, overrides: [{ method: "popup", minutes: 1440 }, { method: "popup", minutes: 15 }] });
    expect(ev.description).toContain("Példa Kft.");
    expect(row!.setMembership).toContain("gcal:42:ev1");
  });

  it("a second callback on the same lead reschedules the open one and moves the event", async () => {
    const { fetchImpl, calls } = googleFake();
    await scheduleCallback(1, 7, input, fetchImpl);
    d.task.findFirst.mockImplementation(async () => row); // the open callback now exists
    await scheduleCallback(1, 7, { date: "2099-12-21", time: "09:00", note: "" }, fetchImpl);
    expect(d.task.create).toHaveBeenCalledTimes(1);
    expect((row!.dueDate as Date).toISOString()).toBe("2099-12-21T08:00:00.000Z");
    expect(calls.filter((c) => c.method === "PATCH" && c.url.endsWith("/events/ev1"))).toHaveLength(1);
  });

  it("Google error: the task is still saved and a soft warning comes back", async () => {
    const res = await scheduleCallback(1, 7, input, googleFake({ fail: true }).fetchImpl);
    expect(d.task.create).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ taskId: 900 });
    expect(res && "warning" in res && res.warning).toBeTruthy();
  });

  it("tokens never leave the server: results and the task carry no refresh or access token", async () => {
    const res = await scheduleCallback(1, 7, input, googleFake().fetchImpl);
    const out = JSON.stringify([res, row]);
    expect(out).not.toContain("refresh-1");
    expect(out).not.toContain("at-1");
  });

  it("rejects an impossible or past date (no silent rollover)", async () => {
    for (const bad of [{ date: "2026-02-31", time: "10:00" }, { date: "2099-12-20", time: "25:00" }, { date: "2020-01-01", time: "10:00" }]) {
      expect(await scheduleCallback(1, 7, { ...bad, note: "" }, googleFake().fetchImpl)).toMatchObject({ error: expect.any(String) });
    }
    expect(d.task.create).not.toHaveBeenCalled();
  });

  it("rejects a bad date or an unknown lead without writing", async () => {
    expect(await scheduleCallback(1, 7, { date: "x", time: "10:00", note: "" }, googleFake().fetchImpl)).toMatchObject({ error: expect.any(String) });
    d.lead.findFirst.mockResolvedValue(null);
    expect(await scheduleCallback(1, 7, input, googleFake().fetchImpl)).toMatchObject({ error: expect.any(String) });
    expect(d.task.create).not.toHaveBeenCalled();
  });
});

describe("syncCallbackEvent", () => {
  it("completed task: the event is deleted and the tag removed", async () => {
    row = { id: 900, title: "t", description: null, dueDate: new Date(), status: "done", assignedToId: 42, leadId: 7, setMembership: [CALLBACK_TAG, "gcal:42:ev1"] };
    const { fetchImpl, calls } = googleFake();
    expect(await syncCallbackEvent(1, 900, fetchImpl)).toEqual({ ok: true, eventId: null });
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/events/ev1"))).toBe(true);
    expect(row.setMembership).toEqual([CALLBACK_TAG]);
  });

  it("a task that is not a callback is never touched", async () => {
    row = { id: 5, title: "t", description: null, dueDate: new Date(), status: "created", assignedToId: 42, leadId: 7, setMembership: [] };
    const { fetchImpl, calls } = googleFake();
    await syncCallbackEvent(1, 5, fetchImpl);
    expect(calls).toHaveLength(0);
  });

  it("removeCallbackEvent deletes the event of a task about to be deleted", async () => {
    const { fetchImpl, calls } = googleFake();
    await removeCallbackEvent(1, [CALLBACK_TAG, "gcal:42:ev1"], fetchImpl);
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/events/ev1"))).toBe(true);
  });
});

describe("review fixes (PR 224)", () => {
  it("syncLeadCallbackEvents: a callback closed by a lead move or call log loses its event", async () => {
    row = { id: 900, title: "t", description: null, dueDate: new Date(), status: "done", assignedToId: 42, leadId: 7, setMembership: [CALLBACK_TAG, "gcal:42:ev1"] };
    d.task.findMany.mockResolvedValue([{ id: 900 }]);
    const { fetchImpl, calls } = googleFake();
    await syncLeadCallbackEvents(1, 7, fetchImpl);
    expect(d.task.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: 1, leadId: 7, setMembership: { has: CALLBACK_TAG } });
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/events/ev1"))).toBe(true);
  });

  it("connectWithCode refuses a grant without the calendar scope", async () => {
    const f = vi.fn(async () => Response.json({ refresh_token: "r", scope: "openid email" }));
    expect(await connectWithCode(1, 42, "c", f as unknown as typeof fetch)).toEqual({ error: "missing_scope" });
    expect(d.$executeRaw).not.toHaveBeenCalled();
  });

  it("disconnect revokes with the token in the body, not the URL", async () => {
    const { fetchImpl, calls } = googleFake();
    await disconnectCalendar(1, 42, fetchImpl);
    const revoke = calls.find((c) => c.url.includes("/revoke"))!;
    expect(revoke.url).not.toContain("refresh-1");
    expect(revoke.body).toContain("token=refresh-1");
  });
});
