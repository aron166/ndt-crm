import { describe, expect, it } from "vitest";
import { opensAsList } from "./view";

describe("/leads", () => {
  it.each([[undefined, true], ["queue", true], ["board", false], ["lost", false], ["closed", false]])("view %s opens as a list: %s", (view, list) => {
    expect(opensAsList(view)).toBe(list);
  });
});
