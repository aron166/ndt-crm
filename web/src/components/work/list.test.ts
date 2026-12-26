import { describe, expect, it } from "vitest";
import type { WorkRow } from "@/lib/work/read";
import { jobsHref, jobsIn, jobTopic, parseJobs, stageOf, stageWord } from "./list";

const now = new Date("2026-12-22T10:00:00Z"); // a Tuesday
const job = (id: number, o: Partial<WorkRow> = {}): WorkRow => ({
  id, leadId: id, title: "Hídvizsgálat", kind: "service", customer: `Cég ${id}`, person: null, owner: "Áron", ownerId: 1, net: 100, place: "todo", label: "To do", step: "Book a time",
  due: new Date("2026-12-24T00:00:00Z"), finished: false, acceptedAt: now, endedAt: null, invoicedAt: null, paymentDue: null, paidAt: null, ...o,
});
const rows = [
  job(1, { due: new Date("2026-12-20T00:00:00Z"), place: "invoiced" }), job(2), job(3, { place: "booked", ownerId: null, owner: null }),
  job(4, { finished: true, place: "paid", due: null, endedAt: now }), job(5, { finished: true, place: "done", due: null, net: 0 }), job(6, { finished: true, place: "cancelled", due: null }),
];
const ids = (raw: Record<string, string>) => jobsIn(rows, parseJobs(raw), now).map((w) => w.id);

describe("the list of jobs", () => {
  it("open ones first; paid, done for free and cancelled ones are finished", () => {
    expect(ids({})).toEqual([1, 2, 3]);
    expect(ids({ show: "finished" })).toEqual([4, 5, 6]);
    expect(ids({ show: "all" })).toHaveLength(6);
  });
  it("a place, a day and an owner narrow the open ones", () => {
    expect(ids({ place: "invoiced" })).toEqual([1]);
    expect(ids({ day: "late" })).toEqual([1]);
    expect(ids({ day: "thu", place: "booked" })).toEqual([3]);
    expect(ids({ owner: "none" })).toEqual([3]);
  });
  it("a job done for free is not one to invoice", () => expect(ids({ place: "done" })).toEqual([]));
  it("a bill that went out before the work is done counts as money to collect", () => {
    const early = [
      job(7, { label: "To do, already invoiced", invoicedAt: now }), job(8, { label: "To do, already paid", invoicedAt: now, paidAt: now }),
      job(9, { place: "booked", label: "Out with the customer" }), job(10, { place: "invoiced", label: "To collect", invoicedAt: now }),
    ];
    expect(early.map(stageOf)).toEqual(["invoiced", "todo", "booked", "invoiced"]);
    expect(early.map(stageWord)).toEqual(["To collect", "To do, paid", "Out", "To collect"]);
    expect([jobsIn(early, parseJobs({ place: "invoiced" }), now), jobsIn(early, parseJobs({ place: "todo" }), now)].map((r) => r.map((w) => w.id))).toEqual([[7, 10], [8]]);
  });
  it("finds without accents, by customer or by what it is about", () => expect([ids({ q: "ceg 2" }), ids({ q: "hidviz survey" })]).toEqual([[2], [1, 2, 3]]));
  it("the address survives a round trip, the old one of the paid jobs opens the finished ones, and bad values fall back", () => {
    const t = parseJobs({ place: "done", day: "fri", owner: "2", q: "híd" });
    expect(parseJobs(Object.fromEntries(new URL(`http://x${jobsHref(t)}`).searchParams))).toEqual(t);
    expect(parseJobs({ place: "paid" })).toMatchObject({ show: "finished", place: null });
    expect(jobsHref(parseJobs({ place: "x", day: "x", show: "x" }))).toBe("/work");
  });
  it("a job named after its kind has nothing more to say", () => {
    expect([jobTopic({ title: "Survey", kind: "service" }), jobTopic({ title: "Minta érdeklődés: Pincefal", kind: "service" })]).toEqual([null, "Pincefal"]);
  });
});
