import { expect, it } from "vitest";
import { shortDate } from "./short-date";

it("the year only when it is another one, the day as it is in Budapest", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  expect(shortDate(new Date("2026-03-05"), now)).toBe("5 Mar");
  expect(shortDate(new Date("2025-12-26"), now)).toBe("26 Dec 2025");
  expect(shortDate(new Date("2026-12-25T23:30:00Z"), now)).toBe("26 Dec");
});
