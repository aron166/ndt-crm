// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeadProps } from "./v2/lead-types";

/** What the page of an opportunity is given, on a real database: the same money and the same day as the list. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
let current = 0;
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => current }));
vi.mock("@/lib/actor", async (real) => ({ ...(await real<object>()), requireCrmUser: async () => null, getActor: async () => ({ userId: null, email: null }) }));

describe.skipIf(!enabled)("the page of an opportunity (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"], tenantId: number, companyId: number;
  const mark = Date.now(), at = (days: number) => new Date(mark + days * 86_400_000);
  let n = 0;

  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    tenantId = current = (await db.tenant.create({ data: { name: "IT Page", slug: `it-page-${mark}` } })).id;
    companyId = (await db.company.create({ data: { tenantId, name: "Minta Kft." } })).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  const lead = (o: object) => db.lead.create({ data: { tenantId, companyId, subject: "IT", status: "contacting", nextAction: "Call", ...o } });
  const given = async (leadId: number) => {
    const { LeadDetail } = await import("./LeadDetail");
    return ((await LeadDetail({ leadId })) as unknown as { props: LeadProps }).props;
  };
  const listed = async (id: number, scope?: "open") => {
    const { loadLeadRows } = await import("../table/load");
    return (await loadLeadRows(tenantId, scope)).rows.find((r) => r.id === id)!;
  };

  const accepted = async (leadId: number, kind: string, template: string, netAmount: number, days: number) => {
    const q = await db.quote.create({ data: { tenantId, companyId, leadId, template, quoteNumber: `IT-${mark}-${++n}`, title: "IT", status: "accepted", netAmount, createdAt: at(days), sentAt: at(days), acceptedAt: at(days) } });
    await db.work.create({ data: { tenantId, leadId, companyId, quoteId: q.id, title: "IT", kind, netAmount, acceptedAt: at(days), acceptedVia: "call", nextDue: at(9) } });
  };

  it("agreed is what the sale was won with, as in the list: neither the paid demo nor a job from before it was lost", async () => {
    const { id } = await lead({ status: "won", outcome: "won", nextAction: null });
    await accepted(id, "service", "big_service", 700_000, -90);
    await db.leadStatusHistory.create({ data: { tenantId, leadId: id, fromStatus: "won", toStatus: "lost", event: "lost", at: at(-60) } });
    await accepted(id, "demo", "demo", 100_000, -20);
    await accepted(id, "service", "big_service", 480_000, -5);
    expect((await given(id)).agreed).toBe(480_000);
    expect((await listed(id)).value).toBe(480_000);
  });
  it("nothing is agreed while it is open, or when only a demo was accepted", async () => {
    expect((await given((await lead({})).id)).agreed).toBeNull();
    const { id } = await lead({ status: "won", outcome: "won", nextAction: null });
    await accepted(id, "demo", "demo", 100_000, -3);
    expect((await given(id)).agreed).toBeNull();
  });

  it("the next step falls when the list says so: only an agreed hour is an hour, a paused one waits for its day", async () => {
    const hour = new Date(new Date(at(-1)).setUTCHours(9, 30, 0, 0));
    const ruled = await lead({ nextDue: hour }), agreed = await lead({ nextDue: hour }), paused = await lead({ status: "recall", nextDue: at(-9), recallDate: at(5) });
    await db.task.create({ data: { tenantId, leadId: ruled.id, title: "Call", type: "call", status: "created", dueDate: hour, setMembership: ["w2_lifecycle"] } });
    await db.task.create({ data: { tenantId, leadId: agreed.id, title: "Call back", type: "call", status: "created", dueDate: hour, setMembership: ["callback"] } });
    for (const { id } of [ruled, agreed, paused]) expect(new Date((await given(id)).lead.nextDue!)).toEqual(new Date((await listed(id)).nextDue!));
    expect(new Date((await given(agreed.id)).lead.nextDue!)).toEqual(hour);
    expect(new Date((await given(ruled.id)).lead.nextDue!).getTime() % 86_400_000).toBe(0);
    // What the row of a task needs to know whether its hour was agreed.
    expect((await given(agreed.id)).openTasks[0]).toMatchObject({ setMembership: ["callback"], startsAt: null });
  });
});
