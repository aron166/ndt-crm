import { describe, expect, it } from "vitest";
import { jobsIn, parseJobs } from "@/components/work/list";
import type { WorkRow } from "@/lib/work/read";
import { axisOf, inWords, moneyOf, type MoneyJob } from "./money";

const now = new Date("2026-12-26T10:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
let id = 0;
const job = (j: Partial<MoneyJob>): MoneyJob => ({ id: ++id, place: "invoiced", net: 100, invoicedAt: d("2026-12-01"), paymentDue: null, paidAt: null, ...j });
const month = (m: ReturnType<typeof moneyOf>, label: string) => m.months.find((x) => x.label === label)!;

describe("money by month", () => {
  const labels = (m: ReturnType<typeof moneyOf>) => m.months.map((x) => x.label);
  it("starts at the first month with money, at most five back, and ends with the next one", () => {
    const paid = (day: string) => job({ place: "paid", paidAt: d(day) });
    expect(labels(moneyOf([paid("2026-07-10"), paid("2026-12-02")], now))).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan"]);
    expect(labels(moneyOf([paid("2026-06-30"), paid("2026-09-10")], now))).toEqual(["Sep", "Oct", "Nov", "Dec", "Jan"]);
    expect(labels(moneyOf([paid("2026-07-10")], new Date("2027-01-05T10:00:00Z")))).toEqual(["Nov", "Dec", "Jan", "Feb"]);
  });
  it("never shows fewer than four months, with money or without", () => {
    for (const jobs of [[], [job({ place: "paid", paidAt: d("2026-12-02") })], [job({ paymentDue: d("2027-01-10") })], [job({ place: "paid", net: 0, paidAt: d("2026-08-02") })]]) {
      const m = moneyOf(jobs, now);
      expect(labels(m)).toEqual(["Oct", "Nov", "Dec", "Jan"]);
      expect(m.months.filter((x) => x.now).map((x) => x.key)).toEqual(["2026-12"]);
    }
    expect(moneyOf([], now).toCollect).toMatchObject({ sum: 0, count: 0 });
  });
  it("puts paid money in the month it came, by the Budapest day, and leaves older money out", () => {
    const m = moneyOf([
      job({ place: "paid", net: 500, paidAt: new Date("2026-11-30T23:30:00Z") }), // 1 December in Budapest
      job({ place: "paid", net: 70, paidAt: d("2026-10-02") }), job({ place: "paid", net: 9, paidAt: d("2025-12-02") }),
    ], now);
    expect([month(m, "Dec").paid, month(m, "Nov").paid, month(m, "Oct").paid]).toEqual([500, 0, 70]);
    expect(m.toCollect.count).toBe(0);
  });
  it("an unpaid invoice stands where it is due; a late one in this month", () => {
    const m = moneyOf([job({ net: 720, paymentDue: d("2026-10-22") }), job({ net: 50, paymentDue: d("2026-12-26") }), job({ net: 390, paymentDue: d("2027-01-10") }), job({ net: 30, paymentDue: d("2027-03-01") })], now);
    expect(month(m, "Dec")).toMatchObject({ overdue: 720, coming: 50 });
    expect(month(m, "Oct")).toMatchObject({ overdue: 0, coming: 0 });
    expect(month(m, "Jan").coming).toBe(390);
    expect(m.later).toBe(30);
    expect(m.toCollect).toMatchObject({ sum: 1190, count: 4, href: "/work?place=invoiced" });
    expect(m.overdue).toMatchObject({ sum: 720, count: 1, href: expect.stringMatching(/^\/work\/\d+$/) });
  });
  it("an invoice without a due date is to collect, in no column and not late", () => {
    const m = moneyOf([job({ net: 240 })], now);
    expect(m).toMatchObject({ undated: 240, toCollect: { sum: 240, count: 1 }, overdue: { count: 0 } });
    expect(m.months.every((x) => x.paid + x.overdue + x.coming === 0)).toBe(true);
  });
  it("a job without a price is counted, not summed; a free or cancelled one asks for nothing", () => {
    const m = moneyOf([
      job({ place: "done", net: null, invoicedAt: null }), job({ place: "done", net: 390, invoicedAt: null }), job({ place: "done", net: 0, invoicedAt: null }),
      job({ place: "cancelled", net: 80 }),
    ], now);
    expect(m.toInvoice).toMatchObject({ sum: 390, count: 2, unpriced: 1, href: "/work?place=done" });
    expect(m.toCollect.count).toBe(0);
  });
  it("invoiced before it was done: the link leads where Work lists every unpaid bill", () => {
    const jobs = [job({}), job({ place: "booked" }), job({ place: "todo" })], { toCollect } = moneyOf(jobs, now);
    expect(toCollect.href).toBe("/work?place=invoiced");
    const query = parseJobs(Object.fromEntries(new URL(toCollect.href, "http://x").searchParams));
    const rows = jobs.map((j) => ({ ...j, finished: false, title: "Slab", kind: "service", label: "", customer: "Minta Kft." }) as unknown as WorkRow);
    expect(jobsIn(rows, query, now)).toHaveLength(toCollect.count);
    expect(moneyOf(jobs.slice(1), now).toCollect.href).toBe("/work?place=invoiced"); // none of them is done
    expect(moneyOf([], now).toCollect.href).toBe("/work");
  });
});

describe("one month is a sentence, not a chart", () => {
  const paid = (day: string, net = 5_050_000) => job({ place: "paid", net, paidAt: d(day) });
  it.each([
    ["one month with both", [paid("2026-12-02"), job({ net: 720_000, paymentDue: d("2026-12-20") })], "December: 5.1M paid, 720k overdue"],
    ["only a payment ahead", [job({ net: 390_000, paymentDue: d("2027-01-10") })], "January: 390k coming"],
    ["nothing at all", [], "Nothing paid yet"],
    ["two months", [paid("2026-12-02"), paid("2026-08-02")], null],
  ])("%s", (_name, jobs, text) => expect(inWords(moneyOf(jobs, now))).toBe(text));
});

describe("axis", () => {
  it.each([[0, [0]], [1_220_000, [0, 800_000, 1_600_000]], [2_000_000, [0, 1_000_000, 2_000_000]], [95_000, [0, 50_000, 100_000]], [1, [0, 0.5, 1]]])("%s", (max, ticks) => expect(axisOf(max)).toEqual(ticks));
});
