import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rateLimit, validateAppKey } from "@/lib/app-key-auth";
import { GET as getQueue } from "../queue/route";
import { GET } from "./route";

// What other programs read. The screens have newer words and rules for jobs (placeLabel, stepOf, dueOf); none of them may get in here.

const db = vi.hoisted(() => {
  const none = () => ({ findMany: vi.fn(async (): Promise<unknown[]> => []), findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => null) });
  return { lead: none(), work: none(), task: none(), interaction: none(), leadProposal: none(), leadStatusHistory: none(), tenant: none(), auditLog: none() };
});
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/app-key-auth", () => ({ validateAppKey: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/lib/report-error", () => ({ reportError: (_where: string, err: unknown) => { throw err; } }));

const d = (s: string) => new Date(s);
const person = { id: 3, firstName: "Márton", lastName: "Szabó", phone: "+36 30 000 0001", email: null };
const job = (id: number, o: object) => ({
  id, leadId: 10 + id, title: "Slab", kind: "service", netAmount: 480_000, nextDue: d("2027-01-10"), startedAt: null, doneAt: null, cancelledAt: null, invoicedAt: null, invoiceNumber: "T-1", paymentDue: null, paidAt: null,
  acceptedAt: d("2026-12-01T09:00:00Z"), assignedToId: 9, assignedTo: { name: "Anna" }, tasks: [], company: { id: 4, name: `Cég ${id}` }, person, ...o,
});
const lead = {
  id: 7, status: "contacting", attempts: 2, assignedToId: 9, assignedTo: { name: "Anna" }, offerType: null, nextAction: "3. hívás", nextDue: d("2026-12-26T08:00:00Z"), statusEnteredAt: d("2026-12-24T08:00:00Z"),
  recallReason: null, recallDate: null, companyId: null, createdAt: d("2026-12-20T08:00:00Z"), company: null, people: [{ person }], contact: null,
  tier: "A", subject: "Slab", serviceInterest: null, qualification: null, customFields: null, sourceApp: null,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: d("2026-12-26T10:00:00Z") });
  vi.mocked(validateAppKey).mockResolvedValue({ keyId: 1, tenantId: 4, appSlug: "cockpit" } as never);
  vi.mocked(rateLimit).mockReturnValue(true as never);
  db.lead.findMany.mockImplementation(async (...a: unknown[]) => ((a[0] as { select?: { nextDue?: boolean } }).select?.nextDue ? [lead] : []));
});
afterEach(() => vi.useRealTimers());

it("the digest: the jobs of today with their old words and days", async () => {
  db.work.findMany.mockResolvedValue([
    job(1, { doneAt: d("2026-12-20T09:00:00Z"), nextDue: d("2026-12-24") }),
    job(2, { doneAt: d("2026-12-01T09:00:00Z"), invoicedAt: d("2026-12-02T09:00:00Z"), paymentDue: d("2026-12-10"), nextDue: d("2026-12-20") }),
    job(3, { invoicedAt: d("2026-12-01T09:00:00Z"), paymentDue: d("2026-12-09") }), // an advance is late, the work is not due: not of today
    job(4, { invoicedAt: d("2026-12-01T09:00:00Z"), paymentDue: d("2026-12-09"), nextDue: d("2026-12-26") }),
    job(5, { company: null, nextDue: d("2026-12-21"), tasks: [{ id: 1, startsAt: d("2026-12-26T13:00:00Z"), bookingKind: "job" }] }),
    job(6, { nextDue: d("2027-01-02") }),
  ]);
  const { ok, digest } = await (await GET(new Request("http://x/api/leads/digest"))).json();
  const row = { title: "Slab", kind: "service", person: "Márton Szabó", owner: "Anna", ownerId: 9, net: 480_000, finished: false, acceptedAt: "2026-12-01T09:00:00.000Z", endedAt: null };
  expect(ok).toBe(true);
  expect(digest.jobs).toEqual([
    { ...row, id: 2, leadId: 12, customer: "Cég 2", place: "invoiced", label: "Invoiced", step: "Check the payment", due: "2026-12-20T00:00:00.000Z" },
    { ...row, id: 1, leadId: 11, customer: "Cég 1", place: "done", label: "Done", step: "Send the invoice", due: "2026-12-24T00:00:00.000Z" },
    { ...row, id: 4, leadId: 14, customer: "Cég 4", place: "todo", label: "To do, already invoiced", step: "Book a time", due: "2026-12-26T00:00:00.000Z" },
    { ...row, id: 5, leadId: 15, customer: "Márton Szabó", person: null, place: "booked", label: "Booked", step: "On site", due: "2026-12-26T13:00:00.000Z" },
  ]);
  const person7 = { id: 7, name: "Szabó Márton", status: "contacting", ownerName: "Anna", attempts: 2, nextAction: "3. hívás", nextDue: "2026-12-26T08:00:00.000Z", statusEnteredAt: "2026-12-24T08:00:00.000Z", recallDate: null };
  expect(digest).toEqual({
    jobs: digest.jobs, dueToday: [], overdue: [person7], pastMaxAge: [], noNextAction: [],
    text: [
      "Lejárt (1)", "- #7 Szabó Márton [contacting, 2. próbálkozás]: 3. hívás (Anna)", "Mai és lejárt munkák (4)",
      "- Cég 2: felmérés, Slab (Anna)", "- Cég 1: felmérés, Slab (Anna)", "- Cég 4: felmérés, Slab (Anna)", "- Márton Szabó: felmérés, Slab (Anna)",
    ].join("\n"),
  });
  expect(db.work.findMany.mock.calls).toEqual([[expect.objectContaining({ where: { AND: [{ tenantId: 4 }, { nextDue: { not: null } }] }, take: 500 })]]);
});

it("the call list: the hour of a step as it is stored, and late once that has passed", async () => {
  const { items } = await (await getQueue(new Request("http://x/api/leads/queue"))).json();
  expect(items).toEqual([{
    id: 7, name: "Márton Szabó", personName: "Márton Szabó", role: null, town: null, phone: "+36 30 000 0001", tier: "A", attempts: 2,
    nextAction: "3. hívás", nextDue: "2026-12-26T08:00:00.000Z", status: "contacting", group: "overdue",
  }]);
});
