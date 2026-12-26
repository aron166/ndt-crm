import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { dueLabel, isLate, whenOfTask } from "./due";

const now = new Date("2026-12-26T19:00:00Z"); // 20:00 in Budapest
const d = (s: string) => new Date(s);
const late = (t: Parameters<typeof whenOfTask>[0]) => { const w = whenOfTask(t); return w.at != null && isLate(w.at, now, !w.agreed); };

describe("what is late", () => {
  const nine = d("2026-12-26T08:00:00Z");
  it("an agreed hour is late once it has passed: a call back, a meeting", () => {
    expect(late({ type: "call", dueDate: nine, setMembership: [CALLBACK_TAG] })).toBe(true);
    expect(late({ type: "meeting", dueDate: nine, startsAt: nine })).toBe(true);
    expect(late({ type: "call", dueDate: d("2026-12-26T19:30:00Z"), setMembership: [CALLBACK_TAG] })).toBe(false);
  });
  it("everything else from the next day in Budapest, whatever hour a rule gave it", () => {
    for (const type of ["call", "email", "internal", null]) expect(late({ type, dueDate: nine, setMembership: ["w2_lifecycle"] })).toBe(false);
    expect(late({ type: "call", dueDate: d("2026-12-25T22:59:00Z") })).toBe(true);
    expect(late({ type: "call", dueDate: d("2026-12-25T23:41:00Z") })).toBe(false); // 00:41 today
    expect(late({ type: "call", dueDate: d("2026-12-26"), setMembership: [CALLBACK_TAG] })).toBe(false); // a day without an hour
    expect(late({ type: "call", dueDate: null })).toBe(false);
  });
  it("a meeting is for the hour it starts at, not for the day it had before", () => {
    expect(whenOfTask({ type: "meeting", dueDate: d("2026-12-20"), startsAt: d("2026-12-28T09:00:00Z") })).toEqual({ at: d("2026-12-28T09:00:00Z"), agreed: true });
  });
  it("the words follow the same rule", () => {
    expect(dueLabel(nine, now)).toEqual({ text: "today 09:00, late", late: true });
    expect(dueLabel(nine, now, true)).toEqual({ text: "today", late: false });
    expect(dueLabel(d("2026-12-25T10:00:00Z"), now, true)).toEqual({ text: "1 day late", late: true });
  });
});
