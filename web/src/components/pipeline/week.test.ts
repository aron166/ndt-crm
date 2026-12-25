import { expect, it } from "vitest";
import { weekOf } from "./week";

it("counts late steps apart, then the coming days, and leaves the rest out", () => {
  const now = new Date("2026-12-25T10:00:00Z"); // a Friday
  const at = (s: string) => new Date(s);
  const w = weekOf([at("2026-12-24T09:00:00Z"), at("2026-12-25T08:00:00Z"), at("2026-12-25T15:00:00Z"), at("2026-12-27T09:00:00Z"), at("2027-02-01T09:00:00Z"), null], now);
  expect(w.map((d) => [d.label, d.count])).toEqual([["Late", 2], ["Today", 1], ["Sat", 0], ["Sun", 1], ["Mon", 0], ["Tue", 0], ["Wed", 0]]);
});
