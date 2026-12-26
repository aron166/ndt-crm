import { describe, it, expect } from "vitest";
import { parseTheme, DEFAULT_THEME } from "./theme";
import { STATUS_LABELS } from "@/lib/marketing/types";

// The root layout renders whatever this returns into <html data-theme>, so any cookie value has to land on a theme.
describe("parseTheme", () => {
  it("reads the two choices", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
  });

  it("is light for somebody who never chose, and for anything else", () => {
    expect(DEFAULT_THEME).toBe("light");
    for (const v of [undefined, null, "", "Dark", "system", "dark;x"]) expect(parseTheme(v)).toBe("light");
  });
});

describe("STATUS_LABELS", () => {
  it("gives every status a non-empty, unique label", () => {
    const labels = Object.values(STATUS_LABELS);
    for (const l of labels) expect(l.trim()).not.toBe("");
    expect(new Set(labels).size).toBe(labels.length);
  });
});
