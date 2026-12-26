import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { dueLabel, isLate, isLongOverdue, stepDue, whenOfTask } from "./due";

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

describe("the day an opportunity waits for", () => {
  const open = (nextDue: string | null, o: { status?: string; recallDate?: Date | null } = {}) => ({ status: "contacting", recallDate: null, ...o, nextDue: nextDue ? d(nextDue) : null });
  const at = "2026-12-25T23:34:00Z"; // 00:34 today in Budapest
  it("an hour nobody agreed is only its day, and is late from the next one", () => {
    const due = stepDue(open(at))!;
    expect(due).toEqual(d("2026-12-26"));
    expect(dueLabel(due, now)).toEqual({ text: "today", late: false });
    expect(dueLabel(due, d("2026-12-26T23:30:00Z"))).toEqual({ text: "1 day late", late: true });
  });
  it("a call back or a meeting at that very moment makes the hour count, one at another moment does not", () => {
    expect(stepDue(open(at), new Set([+d(at)]))).toEqual(d(at));
    expect(dueLabel(stepDue(open(at), new Set([+d(at)]))!, now)).toEqual({ text: "today 00:34, late", late: true });
    expect(stepDue(open(at), new Set([+d("2026-12-26T09:00:00Z")]))).toEqual(d("2026-12-26"));
  });
  it("a paused one waits for the day it is to be taken up again, whatever its step says", () => {
    const back = d("2027-01-20T09:00:00Z");
    expect(stepDue(open("2026-12-20", { status: "recall", recallDate: back }))).toEqual(d("2027-01-20"));
    expect(stepDue(open(null, { status: "recall", recallDate: back }), new Set([+back]))).toEqual(back);
    expect(stepDue(open("2026-12-20", { status: "recall" }))).toEqual(d("2026-12-20"));
    expect(stepDue(open("2026-12-20", { recallDate: back }))).toEqual(d("2026-12-20")); // taken up again: the old date says nothing
    expect(stepDue(open(null))).toBeNull();
  });
});

describe("late for more than a week", () => {
  const noon = d("2026-11-10T11:00:00Z");
  it.each([["2026-11-03T00:00:00Z", false], ["2026-11-02T22:59:00Z", true], ["2026-11-10T00:00:00Z", false]])("%s: %s", (iso, long) => expect(isLongOverdue(d(iso), noon)).toBe(long));
  it("without a date it is never late", () => expect(isLongOverdue(null, noon)).toBe(false));
});
