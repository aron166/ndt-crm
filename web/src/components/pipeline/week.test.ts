import { expect, it } from "vitest";
import { dayOf, weekOf } from "./week";

it("counts late steps apart, then the coming days, and leaves the rest out", () => {
  const now = new Date("2026-12-25T10:00:00Z"); // a Friday
  const at = (s: string) => new Date(s);
  const w = weekOf([at("2026-12-24T09:00:00Z"), at("2026-12-25T08:00:00Z"), at("2026-12-25T15:00:00Z"), at("2026-12-27T09:00:00Z"), at("2027-02-01T09:00:00Z"), null], now);
  expect(w.map((d) => [d.label, d.count])).toEqual([["Late", 2], ["Today", 1], ["Sat", 0], ["Sun", 1], ["Mon", 0], ["Tue", 0], ["Wed", 0]]);
});

it("a day filters exactly the steps it counts", () => {
  const now = new Date("2026-12-25T23:30:00Z"); // already Saturday in Budapest
  const due = ["2026-12-25T10:00:00Z", "2026-12-26T00:00:00Z", "2026-12-26T15:00:00Z", "2026-12-28T09:00:00Z", "2026-12-31T09:00:00Z", "2027-01-01T09:00:00Z"].map((d) => new Date(d));
  expect(due.map((d) => dayOf(d, now))).toEqual(["late", "today", "today", "mon", "thu", null]);
  for (const d of weekOf(due, now)) expect(due.filter((x) => dayOf(x, now) === d.key)).toHaveLength(d.count);
});
it("the day names stay one apart when the clocks change", () => {
  expect(weekOf([], new Date("2026-10-24T22:30:00Z")).map((d) => d.label)).toEqual(["Late", "Today", "Mon", "Tue", "Wed", "Thu", "Fri"]);
});
