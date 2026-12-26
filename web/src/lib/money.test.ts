import { expect, it } from "vitest";
import { money, moneyShort } from "./money";

it("writes whole and short sums", () => {
  expect(money(5900000)).toBe("5,900,000 Ft");
  expect([5900000, 12000000, 320000, 9500, 0].map(moneyShort)).toEqual(["5.9M Ft", "12M Ft", "320k Ft", "9,500 Ft", "0 Ft"]);
});

it("a sum just under a million is a million, not 1000k", () => {
  expect([999_499, 999_500, 999_999, 1_000_000].map(moneyShort)).toEqual(["999k Ft", "1M Ft", "1M Ft", "1M Ft"]);
});
