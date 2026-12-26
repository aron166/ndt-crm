import { expect, it } from "vitest";
import { comingDays, type ComingItem } from "./coming";

const now = new Date("2026-12-26T10:00:00Z");
let n = 0;
const item = (at: string, i: Partial<ComingItem> = {}): ComingItem => ({ key: String(++n), leadId: null, at: new Date(at), booked: false, type: "call", name: "Minta", what: null, href: "/", amount: null, ...i });

it("is the seven days after today, each with its name", () => {
  expect(comingDays([], now).map((d) => d.label)).toEqual(["Sun 27", "Mon 28", "Tue 29", "Wed 30", "Thu 31", "Fri 1", "Sat 2"]);
});
it("agreed times by the hour, the rest counted by kind; today and the eighth day are not in it", () => {
  const days = comingDays([
    item("2026-12-26T15:00:00Z"), item("2027-01-03T00:00:00Z"),
    item("2026-12-28T13:00:00Z", { booked: true, type: "visit", name: "B" }), item("2026-12-28T08:00:00Z", { booked: true, name: "A" }),
    item("2026-12-28T00:00:00Z", { type: "payment" }), item("2026-12-28T00:00:00Z"), item("2026-12-28T09:00:00Z"),
  ], now);
  expect(days[1].booked.map((b) => b.name)).toEqual(["A", "B"]);
  expect(days[1].words).toBe("2 calls, 1 payment due");
  expect(days.flatMap((d) => [...d.booked, ...d.rest])).toHaveLength(5);
});
it("one opportunity is on a day once: the agreed hour stands for its step and its task", () => {
  const days = comingDays([item("2026-12-28T00:00:00Z", { leadId: 5 }), item("2026-12-28T09:00:00Z", { leadId: 5, booked: true, type: "visit" }), item("2026-12-29T09:00:00Z", { leadId: 5 })], now);
  expect([days[1].booked.length, days[1].rest.length, days[2].rest.length]).toEqual([1, 0, 1]);
});
it("two agreed hours of one opportunity both stand; the same hour from two records is one thing", () => {
  const at = (hour: number, i: Partial<ComingItem>) => item(`2026-12-28T${String(hour).padStart(2, "0")}:00:00Z`, { leadId: 5, booked: true, ...i });
  const [, day] = comingDays([at(8, { name: "call" }), at(13, { name: "visit", type: "visit" }), at(13, { name: "its task", type: "visit" }), item("2026-12-28T00:00:00Z", { leadId: 5 }), item("2026-12-28T00:00:00Z", { leadId: 5, type: "task" })], now);
  expect([day.booked.map((b) => b.name), day.words]).toEqual([["call", "visit"], ""]);
});
it("a payment and a step of a job are their own things, whatever else falls on that opportunity", () => {
  const on = (type: ComingItem["type"], i: Partial<ComingItem> = {}) => item("2026-12-28T00:00:00Z", { leadId: 5, type, ...i });
  const [, day] = comingDays([on("visit", { at: new Date("2026-12-28T13:00:00Z"), booked: true }), on("payment"), on("payment"), on("job"), on("call")], now);
  expect([day.booked.length, day.words]).toEqual([1, "2 payments due, 1 job step"]);
  expect(comingDays([on("call"), on("payment"), on("offer")], now)[1].words).toBe("1 call, 1 payment due");
});
it("counts by the Budapest day", () => {
  expect(comingDays([item("2026-12-26T23:30:00Z")], now)[0].rest).toHaveLength(1);
});
