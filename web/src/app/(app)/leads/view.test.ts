import { describe, expect, it } from "vitest";
import { boardHref, boardParams, opensAsList } from "./view";

describe("/leads", () => {
  it.each([[undefined, true], ["queue", true], ["board", false], ["lost", false], ["closed", true], ["converted", true]])("view %s opens as a list: %s", (view, list) => {
    expect(opensAsList(view)).toBe(list);
  });
  it("a lead opened from the board leads back to the same board", () => {
    const board = new URLSearchParams("view=board&owner=all&tier=A&page=3");
    const lead = new URLSearchParams(boardParams(board));
    expect(lead.get("from")).toBe("board");
    expect(boardHref(lead)).toBe("/leads?view=board&owner=all&tier=A");
  });
});
