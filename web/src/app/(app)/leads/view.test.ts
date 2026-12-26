import { expect, it } from "vitest";
import { boardHref, boardParams } from "./view";

it("a lead opened from the board leads back to the same board", () => {
  const board = new URLSearchParams("view=board&kind=offer&owner=2&tier=A&q=h%C3%ADd&page=3");
  const lead = new URLSearchParams(boardParams(board));
  expect(lead.get("from")).toBe("board");
  expect(boardHref(lead)).toBe("/leads?view=board&kind=offer&owner=2&tier=A&q=h%C3%ADd");
});
