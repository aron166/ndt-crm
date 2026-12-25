import { describe, it, expect } from "vitest";
import { parseTheme, DEFAULT_THEME } from "./theme";
import { statusTone, STATUS_TONES, STATUS_LABELS } from "@/lib/marketing/types";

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

describe("statusTone", () => {
  it("keeps a colour only for the meaning states (neutral chips otherwise)", () => {
    expect(STATUS_TONES.rewrite_requested.fg).not.toBe(STATUS_TONES.draft.fg);
    expect(STATUS_TONES.live.fg).not.toBe(STATUS_TONES.draft.fg);
  });

  it("gives every status a non-empty, unique label", () => {
    const labels = Object.values(STATUS_LABELS);
    for (const l of labels) expect(l.trim()).not.toBe("");
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("falls back to the draft tone for an unknown status", () => {
    expect(statusTone("something_new")).toBe(STATUS_TONES.draft);
  });

  it("is tokens only, so it follows the theme", () => {
    for (const tone of Object.values(STATUS_TONES)) {
      expect(tone.fg).toMatch(/^var\(--/);
      expect(tone.bg).toMatch(/^var\(--/);
      expect(tone.line).toMatch(/^var\(--/);
    }
  });
});
