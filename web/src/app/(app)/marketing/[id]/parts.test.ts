import { describe, expect, it } from "vitest";
import { assetHref, fileNameOf, isHttpUrl, type Asset } from "./parts";

const asset = (over: Partial<Asset>): Asset => ({ id: 1, kind: "file", url: "", storagePath: null, mimeType: null, caption: null, sizeBytes: null, ...over });

describe("files of a version", () => {
  it("opens only web addresses", () => {
    expect(isHttpUrl("https://example.hu/a")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("nothing")).toBe(false);
  });
  it("takes the signed address of an upload and never guesses one", () => {
    expect(assetHref(asset({ storagePath: "a/b.pdf" }), { "a/b.pdf": "https://signed" })).toBe("https://signed");
    expect(assetHref(asset({ storagePath: "a/b.pdf", url: "https://example.hu" }), {})).toBeNull();
    expect(assetHref(asset({ kind: "link", url: "https://example.hu" }), {})).toBe("https://example.hu");
    expect(assetHref(asset({ kind: "link", url: "javascript:x" }), {})).toBeNull();
  });
  it("shows a stored file by its own name", () => {
    expect(fileNameOf("t1/123e4567-e89b-12d3-a456-426614174000-flyer.pdf")).toBe("flyer.pdf");
  });
});
