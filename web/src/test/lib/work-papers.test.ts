import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { CONTENT_BUCKET } from "@/lib/content/storage";
import { isPaper, isPaperOf, PAPER_BUCKET, PAPER_EVENT, PAPER_MAX_BYTES, paperName } from "@/lib/work/papers";

describe("papers of a job", () => {
  it("only a photo or a PDF of a sensible size", () => {
    expect(isPaper("application/pdf", 10)).toBe(true);
    expect(isPaper("image/jpeg", PAPER_MAX_BYTES)).toBe(true);
    expect(isPaper("image/jpeg", PAPER_MAX_BYTES + 1)).toBe(false);
    expect(isPaper("image/svg+xml", 10)).toBe(false);
    expect(isPaper("application/pdf", 0)).toBe(false);
  });
  it("a path belongs to one job of one business", () => {
    expect(isPaperOf("t1/works/7/a.pdf", 1, 7)).toBe(true);
    for (const path of ["t2/works/7/a.pdf", "t1/works/77/a.pdf", "t1/works/7/", "t1/works/7/x/a.pdf", "t1/works/7/..", "t1/items/7/a.pdf"]) expect(isPaperOf(path, 1, 7)).toBe(false);
  });
  it("shows the name it was sent with", () => {
    expect(paperName("t1/works/7/0f8fad5b-d9cb-469f-a165-70867728950e-megrendelo.pdf")).toBe("megrendelo.pdf");
    expect(paperName("")).toBe("Paper");
  });
  it("lies in the private bucket, and the clean-up script knows about it", () => {
    expect(PAPER_BUCKET).toBe(CONTENT_BUCKET);
    expect(readFileSync("scripts/storage-orphans.mjs", "utf8")).toContain(`event = '${PAPER_EVENT}'`);
  });
});
