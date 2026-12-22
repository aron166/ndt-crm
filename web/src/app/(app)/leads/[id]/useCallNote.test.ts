import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useCallNote } from "./useCallNote";

const open = (id = 7) => renderHook(() => useCallNote(id));

describe("call note", () => {
  beforeEach(() => sessionStorage.clear());

  it("a typed note is still there after leaving the page and coming back, as often as it takes", () => {
    const first = open();
    act(() => first.result.current.type("Hat helyen kell mérni"));
    first.unmount();
    const second = open();
    expect(second.result.current.note).toBe("Hat helyen kell mérni");
    second.unmount();
    expect(open().result.current.note).toBe("Hat helyen kell mérni"); // reading it does not use it up
    expect(open(8).result.current.note).toBe(""); // another lead has its own
  });

  it("takes over the note the board or the drive list handed over", () => {
    sessionStorage.setItem("callNote:7", JSON.stringify({ note: "Autóból", at: Date.now() }));
    expect(open().result.current.note).toBe("Autóból");
  });

  it("a logged call removes it, also when the page was left before the answer came", () => {
    const page = open();
    act(() => page.result.current.type("Nem vette fel"));
    page.unmount();
    page.result.current.logged("Nem vette fel");
    expect(open().result.current.note).toBe("");
  });

  it("keeps what was typed after the call was sent", () => {
    const page = open();
    act(() => page.result.current.type("Nem vette fel, pénteken újra"));
    act(() => page.result.current.logged("Nem vette fel"));
    expect(page.result.current.note).toBe("Nem vette fel, pénteken újra");
    page.unmount();
    expect(open().result.current.note).toBe("Nem vette fel, pénteken újra");
  });
});
