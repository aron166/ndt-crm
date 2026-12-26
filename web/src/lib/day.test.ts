import { describe, expect, it, vi } from "vitest";
import { budapestDay, wholeDay } from "./day";

describe("the day in Budapest", () => {
  it("is the calendar day there, in winter, in summer and over a new year", () => {
    const day = (iso: string) => new Date(budapestDay(new Date(iso)) * 86_400_000).toISOString().slice(0, 10);
    expect(["2026-12-30T22:59:00Z", "2026-12-30T23:41:00Z", "2026-07-01T21:59:00Z", "2026-07-01T22:00:00Z", "2026-12-31T23:00:00Z"].map(day)).toEqual(["2026-12-30", "2026-12-31", "2026-07-01", "2026-07-02", "2027-01-01"]);
    expect(wholeDay(new Date("2026-12-30T23:41:00Z"))).toEqual(new Date("2026-12-31"));
  });
  // The task list of a large business froze the server on this: every call made its own formatter.
  it("makes no formatter per call", () => {
    const made = vi.spyOn(Intl, "DateTimeFormat");
    for (let i = 0; i < 50; i++) budapestDay(new Date(i * 86_400_000));
    expect(made).not.toHaveBeenCalled();
    made.mockRestore();
  });
});
