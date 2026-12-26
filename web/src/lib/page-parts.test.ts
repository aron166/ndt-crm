import { expect, it } from "vitest";
import { pageParts } from "./page-parts";

it("one page over parts that follow each other: every row once, none left out", () => {
  expect(pageParts(1, 10, [3, 4, 9])).toEqual({ page: 1, total: 16, parts: [{ skip: 0, take: 3 }, { skip: 0, take: 4 }, { skip: 0, take: 3 }] });
  expect(pageParts(2, 10, [3, 4, 9]).parts).toEqual([{ skip: 3, take: 0 }, { skip: 4, take: 0 }, { skip: 3, take: 6 }]);
  expect(pageParts(9, 10, [3, 4, 9]).page).toBe(2); // past the end is the last page
  expect(pageParts(1, 10, [0])).toEqual({ page: 1, total: 0, parts: [{ skip: 0, take: 0 }] });
});
