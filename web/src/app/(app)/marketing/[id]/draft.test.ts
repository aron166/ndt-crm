import { beforeEach, expect, it } from "vitest";
import { clearDraft, readDraft, writeDraft, type Draft } from "./draft";

const draft: Draft = { baseId: 3, body: "Half a sentence", note: "Shorter", keep: [1], links: [{ url: "https://minta.hu", caption: "" }], uploads: [{ path: "p/x.pdf", name: "x.pdf", caption: "" }] };
beforeEach(() => sessionStorage.clear());

it("comes back as it was left, for that item only", () => {
  writeDraft(7, draft);
  expect(readDraft(7)).toEqual(draft);
  expect(readDraft(8)).toBeNull();
  clearDraft(7);
  expect(readDraft(7)).toBeNull();
});

it("something else in its place is no draft", () => {
  for (const raw of ["", "{", "null", "[]", '{"body":4}', '{"body":"x","baseId":"3"}']) {
    sessionStorage.setItem("contentDraft:7", raw);
    expect(readDraft(7)).toBeNull();
  }
});

it("a part that is missing is empty", () => {
  sessionStorage.setItem("contentDraft:7", '{"body":"x","baseId":3}');
  expect(readDraft(7)).toEqual({ baseId: 3, body: "x", note: "", keep: null, links: [], uploads: [] });
});
