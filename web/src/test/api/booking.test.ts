import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// /api/booking route tests: the gate, input validation, and the route check on
// the write. The pure math has its own tests in lib/booking.

const { db, audit, getActor } = vi.hoisted(() => ({
  db: {
    huSettlement: { findMany: vi.fn(), findUnique: vi.fn() },
    equipment: { findMany: vi.fn() },
    tenant: { findUnique: vi.fn() },
    task: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    lead: { findFirst: vi.fn(), updateMany: vi.fn() },
    user: { findFirst: vi.fn() },
  },
  audit: vi.fn(),
  getActor: vi.fn(),
}));

// createBooking runs its check and create inside db.$transaction (advisory lock): the tx is the same table mocks.
vi.mock("@/lib/db", () => ({
  db: { ...db, $transaction: (fn: (tx: unknown) => unknown) => fn({ ...db, $executeRaw: vi.fn(), $queryRaw: vi.fn() }) },
}));
vi.mock("@/lib/audit", () => ({ audit }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const sendConfirmation = vi.hoisted(() => vi.fn());
vi.mock("@/lib/booking/confirmation", () => ({ sendBookingConfirmation: sendConfirmation }));
const syncCalendar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/integrations/google-calendar", async (orig) => ({ ...(await orig<object>()), syncLeadCallbackEvents: syncCalendar }));
vi.mock("@/lib/actor", () => ({ getActor, NOT_A_CRM_USER: "NOT_A_CRM_USER" }));

import { GET as settlementsGET } from "@/app/api/booking/settlements/route";
import { GET as machinesGET } from "@/app/api/booking/machines/route";
import { GET as siteGET } from "@/app/api/booking/leads/[id]/site/route";
import { POST as slotsPOST } from "@/app/api/booking/slots/route";
import { POST as checkPOST } from "@/app/api/booking/check/route";
import { POST as bookingsPOST } from "@/app/api/booking/bookings/route";

const req = (path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/booking/${path}`, body === undefined ? { method: "GET" } : { method: "POST", body: JSON.stringify(body) });

const settlements: Record<number, object> = {
  1235: { id: 1235, name: "Debrecen", county: "Hajdú-Bihar", district: null, lat: 47.5333, lng: 21.6333, postcodes: ["4024"] },
  3001: { id: 3001, name: "Zalaegerszeg", county: "Zala", district: null, lat: 46.8417, lng: 16.8416, postcodes: ["8900"] },
  1184: { id: 1184, name: "Sopron", county: "Győr-Moson-Sopron", district: null, lat: 47.685, lng: 16.5905, postcodes: ["9400"] },
};
const machine = {
  id: 1, name: "BetonRadar 1",
  baseSettlement: { id: 1884, name: "Erd", county: "Pest", district: null, lat: 47.3949, lng: 18.9136, postcodes: ["2030"] },
};
const debrecenTask = {
  id: 50, title: "Demó: Debrecen", startsAt: new Date("2026-11-25T13:00:00Z"), estimatedMinutes: 90,
  bookingKind: "single_machine_demo", equipmentId: 1, leadId: 9,
  siteSettlement: { id: 1235, name: "Debrecen", lat: 47.5333, lng: 21.6333 },
};
// Another lead's visit: on the route, but not among the open visits of lead 5.
const theirs = async ({ where }: { where: { leadId?: number } }) => (where.leadId == null || where.leadId === debrecenTask.leadId ? [debrecenTask] : []);
const lead = { id: 5, outcome: "open", companyId: null, assignedToId: 7, contact: null, company: { name: "Teszt Kft" } };

const impossible = { leadId: 5, settlementId: 3001, siteSource: "stated", kind: "single_machine_demo", startsAt: "2026-11-25T16:00:00+01:00" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-20T09:00:00Z"));
  for (const t of Object.values(db)) for (const f of Object.values(t)) f.mockReset();
  audit.mockReset();
  getActor.mockReset();
  getActor.mockResolvedValue({ userId: 7, email: "a@b.hu" });
  db.equipment.findMany.mockResolvedValue([machine]);
  db.tenant.findUnique.mockResolvedValue({ settings: null });
  db.huSettlement.findUnique.mockImplementation(async ({ where }: { where: { id: number } }) => settlements[where.id] ?? null);
  db.task.findMany.mockResolvedValue([]);
  db.task.create.mockResolvedValue({ id: 900 });
  db.lead.findFirst.mockResolvedValue(lead);
  db.lead.updateMany.mockResolvedValue({ count: 0 });
  syncCalendar.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("gate", () => {
  it("403 on every route for a non-CRM user, no db access", async () => {
    getActor.mockResolvedValue({ userId: null });
    const rs = await Promise.all([
      settlementsGET(req("settlements?q=9400")),
      machinesGET(),
      siteGET(req("leads/5/site"), { params: Promise.resolve({ id: "5" }) }),
      slotsPOST(req("slots", { settlementId: 1235 })),
      checkPOST(req("check", { settlementId: 1235, startsAt: "2026-11-25T15:00:00+01:00" })),
      bookingsPOST(req("bookings", impossible)),
    ]);
    expect(rs.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403]);
    for (const t of Object.values(db)) for (const f of Object.values(t)) expect(f).not.toHaveBeenCalled();
  });
});

describe("slots", () => {
  it("400 on an invalid body", async () => {
    expect((await slotsPOST(req("slots", { settlementId: "x" }))).status).toBe(400);
  });
});

describe("check", () => {
  it("impossible time: infeasible, with feasible alternatives", async () => {
    db.task.findMany.mockImplementation(theirs);
    const res = await checkPOST(req("check", { settlementId: 3001, startsAt: "2026-11-25T16:00:00+01:00", kind: "single_machine_demo" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.feasible).toBe(false);
    expect(body.machines[0].flags.some((f: { code: string; leg?: string }) => f.code === "infeasible" && f.leg === "before")).toBe(true);
    expect(body.alternatives.length).toBeGreaterThan(0);
    for (const a of body.alternatives) expect(a.feasible).toBe(true);
  });

  it("scopes task and equipment queries to the tenant", async () => {
    await checkPOST(req("check", { settlementId: 3001, startsAt: "2026-11-25T16:00:00+01:00", kind: "single_machine_demo" }));
    expect(db.task.findMany.mock.calls[0][0].where.tenantId).toBe(1);
    expect(db.equipment.findMany.mock.calls[0][0].where.tenantId).toBe(1);
  });
});

describe("bookings", () => {
  beforeEach(() => { db.task.findMany.mockImplementation(theirs); });

  it("409 with the check when the time is impossible and no reason is given", async () => {
    const res = await bookingsPOST(req("bookings", impossible));
    expect(res.status).toBe(409);
    expect((await res.json()).check).toBeDefined();
    expect(db.task.create).not.toHaveBeenCalled();
  });

  it("201 with overrideReason, stored on the task", async () => {
    const res = await bookingsPOST(req("bookings", { ...impossible, overrideReason: "customer comes to us" }));
    expect(res.status).toBe(201);
    expect(db.task.create).toHaveBeenCalledTimes(1);
    expect(db.task.create.mock.calls[0][0].data).toMatchObject({
      equipmentId: 1, siteSettlementId: 3001, overrideReason: "customer comes to us", tenantId: 1,
    });
  });

  it("201 for a feasible time, no override stored", async () => {
    db.task.findMany.mockResolvedValue([]);
    const res = await bookingsPOST(req("bookings", { ...impossible, settlementId: 1184, startsAt: "2026-11-26T10:00:00+01:00" }));
    expect(res.status).toBe(201);
    expect(db.task.create.mock.calls[0][0].data.overrideReason).toBeNull();
  });

  it.each([["job", "Munka: "], ["single_machine_demo", "Demó: "]])("a %s visit is named %s", async (kind, name) => {
    db.task.findMany.mockResolvedValue([]);
    const res = await bookingsPOST(req("bookings", { ...impossible, settlementId: 1184, startsAt: "2026-11-26T10:00:00+01:00", kind, overrideReason: "customer asked for it" }));
    expect(res.status).toBe(201);
    expect(db.task.create.mock.calls[0][0].data.title).toMatch(new RegExp(`^${name}`));
  });

  it("a booking syncs the lead's calendar: the call to arrange it is done", async () => {
    await bookingsPOST(req("bookings", { ...impossible, overrideReason: "customer comes to us" }));
    expect(syncCalendar).toHaveBeenCalledWith(1, 5);
  });

  it("'Új időpont' cancels the visit it replaces, which does not block its own new time", async () => {
    // The machine is in Debrecen from 14:00 to 15:30: without the replacement 14:00 in Zalaegerszeg clashes with it.
    db.task.findFirst.mockResolvedValue({ id: 50 });
    const res = await bookingsPOST(req("bookings", { ...impossible, startsAt: "2026-11-25T14:00:00+01:00", replaceTaskId: 50 }));
    expect(await res.json()).toMatchObject({ success: true, overridden: false });
    expect(db.task.findFirst.mock.calls[0][0].where).toMatchObject({ id: 50, tenantId: 1, leadId: 5, type: "meeting" });
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { id: 50, tenantId: 1 }, data: { status: "cancelled" } });
  });

  it("a visit that is not this lead's open one cannot be replaced: nothing is written", async () => {
    db.task.findFirst.mockResolvedValue(null);
    const res = await bookingsPOST(req("bookings", { ...impossible, replaceTaskId: 50 }));
    expect(res.status).toBe(409);
    expect(db.task.create).not.toHaveBeenCalled();
    expect(db.task.updateMany).not.toHaveBeenCalled();
  });

  it("confirmation: asked for after the write; a failing confirmation never fails the booking", async () => {
    db.task.findMany.mockResolvedValue([]);
    sendConfirmation.mockReset().mockRejectedValue(new Error("resend down"));
    const res = await bookingsPOST(req("bookings", { ...impossible, settlementId: 1184, startsAt: "2026-11-26T10:00:00+01:00" }));
    expect(res.status).toBe(201);
    expect(sendConfirmation).toHaveBeenCalledWith(1, 900);
  });
  it("confirmation: a refused booking asks for none", async () => {
    sendConfirmation.mockReset();
    expect((await bookingsPOST(req("bookings", impossible))).status).toBe(409);
    expect(sendConfirmation).not.toHaveBeenCalled();
  });

  it("409 when the typed minutes are shorter than the kind needs, unless a reason is given", async () => {
    const short = { ...impossible, settlementId: 1184, startsAt: "2026-11-26T10:00:00+01:00", kind: "multi_unit_demo", minutes: 15 };
    expect((await bookingsPOST(req("bookings", short))).status).toBe(409);
    expect(db.task.create).not.toHaveBeenCalled();
    expect((await bookingsPOST(req("bookings", { ...short, overrideReason: "only the handover" }))).status).toBe(201);
  });

  it("400 for a time in the past", async () => {
    const past = { ...impossible, settlementId: 1184, startsAt: "2026-11-19T10:00:00+01:00" };
    expect((await bookingsPOST(req("bookings", past))).status).toBe(400);
  });

  it("404 when the lead is not in the tenant", async () => {
    db.lead.findFirst.mockResolvedValue(null);
    expect((await bookingsPOST(req("bookings", impossible))).status).toBe(404);
    expect(db.lead.findFirst.mock.calls[0][0].where).toMatchObject({ tenantId: 1 });
  });

  it("400 for an unknown machine", async () => {
    expect((await bookingsPOST(req("bookings", { ...impossible, machineId: 99 }))).status).toBe(400);
  });
});

describe("settlements", () => {
  it("a postcode searches postcodes.has", async () => {
    db.huSettlement.findMany.mockResolvedValue([settlements[1184]]);
    const res = await settlementsGET(req("settlements?q=9400"));
    expect(res.status).toBe(200);
    expect(db.huSettlement.findMany.mock.calls[0][0].where.postcodes.has).toBe("9400");
  });

  it("a one-letter query returns [] without a db call", async () => {
    const res = await settlementsGET(req("settlements?q=S"));
    expect((await res.json()).settlements).toEqual([]);
    expect(db.huSettlement.findMany).not.toHaveBeenCalled();
  });
});
