import { describe, expect, it } from "vitest";
import { firstPhone, telHref } from "./phone";

describe("firstPhone", () => {
  it("prefers the contact's phone, falls back to the person's when it is missing or blank", () => {
    expect(firstPhone("+36 30 000 0001", "+36 30 000 0002")).toBe("+36 30 000 0001");
    expect(firstPhone(null, "+36 30 000 0002")).toBe("+36 30 000 0002");
    expect(firstPhone("  ", "+36 30 000 0002")).toBe("+36 30 000 0002");
    expect(firstPhone("-", "+36 30 000 0002")).toBe("+36 30 000 0002");
    expect(firstPhone(null, undefined, "")).toBeNull();
  });
  it("takes one number out of a cell that holds several", () => {
    expect(firstPhone("+36300000001:::+3610000002")).toBe("+36300000001");
  });
});

describe("telHref", () => {
  it.each([
    ["+36 30 000-0001", "tel:+36300000001"],
    ["06 30/000 0001", "tel:06300000001"],
    ["36300000001", "tel:+36300000001"],
    ["+36 (0)30 000 0001", "tel:+36300000001"],
    ["(1) 000 0001", "tel:10000001"],
    ["+36300000001:::+3610000002", "tel:+36300000001"],
    ["12", null], ["", null], [null, null],
  ])("%s -> %s", (raw, out) => expect(telHref(raw)).toBe(out));
});
