import { expect, it } from "vitest";
import { money, moneyShort } from "./money";

it("writes whole and short sums", () => {
  expect(money(5900000)).toBe("5,900,000 Ft");
  expect([5900000, 12000000, 320000, 9500, 0].map(moneyShort)).toEqual(["5.9M Ft", "12M Ft", "320k Ft", "9,500 Ft", "0 Ft"]);
});
