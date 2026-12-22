import { describe, expect, it } from "vitest";
import { askedText, buildToday, callOrder, dueLabel, type TodayLead } from "./today";

// 2026-11-10 12:00 Budapest = 11:00Z
const now = new Date("2026-11-10T11:00:00Z");
const lead = (id: number, due: string | null): TodayLead => ({
  id, name: `Minta ${id}`, personName: null, role: null, town: null, phone: null, tier: null, attempts: 0,
  nextAction: null, nextDue: due ? new Date(due) : null, status: "new", asked: null,
});
const callback = (taskId: number, leadId: number, due: string, booked = true) =>
  ({ taskId, due: new Date(due), lead: lead(leadId, due), leadId, booked, title: `Hívás ${taskId}`, href: `/leads/${leadId}` });

describe("buildToday", () => {
  it("puts the most recently late lead first, then what is still ahead today", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-10T14:00:00Z"), lead(2, "2026-11-09T09:00:00Z"), lead(3, "2026-11-02T09:00:00Z"), lead(4, "2026-11-10T08:00:00Z")],
      callbacks: [],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([4, 2, 3, 1]);
  });

  it("shows a lead once: booked for later today under the calls, a missed booking among the due leads", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-10T14:00:00Z"), lead(2, "2026-11-10T08:00:00Z")],
      callbacks: [callback(11, 1, "2026-11-10T14:00:00Z"), callback(12, 2, "2026-11-10T08:00:00Z")],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([2]);
    expect(r.callbacks.map((c) => c.lead.id)).toEqual([1]);
  });

  it("keeps a missed booking whose lead is not in the list (parked in recall), before what is still ahead", () => {
    const r = buildToday({ leads: [], callbacks: [callback(11, 7, "2026-11-10T14:00:00Z"), callback(12, 8, "2026-11-09T08:00:00Z")] }, now);
    expect(r.callbacks.map((c) => c.lead.id)).toEqual([8, 7]);
  });

  it("hides the call task of a due lead, keeps every other call, one row per lead (the most recent)", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-09T09:00:00Z")],
      callbacks: [
        callback(21, 1, "2026-11-09T09:00:00Z", false), callback(24, 99, "2026-11-09T09:00:00Z", false),
        callback(25, 99, "2026-11-08T09:00:00Z", false), { ...callback(26, 0, "2026-11-01T09:00:00Z", false), leadId: null },
      ],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([1]);
    expect(r.callbacks.map((c) => c.taskId)).toEqual([24, 26]);
  });

  it("a lifecycle call due later today does not move the lead out of the due leads", () => {
    const r = buildToday({ leads: [lead(1, "2026-11-10T14:00:00Z")], callbacks: [callback(21, 1, "2026-11-10T14:00:00Z", false)] }, now);
    expect(r).toMatchObject({ leads: [{ id: 1 }], callbacks: [] });
  });

  it("a call booked for today without an hour is still ahead, not missed", () => {
    const r = buildToday({ leads: [lead(1, "2026-11-10T00:00:00Z")], callbacks: [callback(21, 1, "2026-11-10T00:00:00Z")] }, now);
    expect(r).toMatchObject({ leads: [], callbacks: [{ taskId: 21 }] });
  });
});

describe("askedText", () => {
  const l = { message: null, serviceInterest: null, subject: null, customFields: null };
  it("uses the message, then the topic, then nothing", () => {
    expect(askedText({ ...l, message: " Födém\n vizsgálat  kell ", serviceInterest: "Más" })).toBe("Födém vizsgálat kell");
    expect(askedText({ ...l, message: "  ", serviceInterest: "Betonfedés mérés" })).toBe("Betonfedés mérés");
    expect(askedText({ ...l, customFields: { explee: { whyHot: "Árat kért" } } })).toBe("Árat kért");
    expect(askedText(l)).toBeNull();
  });
  it("never shows a form code as the customer's words", () => {
    expect(askedText({ ...l, serviceInterest: "service_concrete", subject: "Pincefal" })).toBe("Pincefal");
  });
  it("shortens at a word", () => {
    const out = askedText({ ...l, message: "alma ".repeat(100) })!;
    expect(out.length).toBeLessThanOrEqual(181);
    expect(out).toMatch(/alma…$/);
  });
});

describe("dueLabel", () => {
  it.each([
    ["2026-11-07T09:00:00Z", "3 napja késik", true],
    ["2026-11-09T22:30:00Z", "tegnap óta késik", true], // 23:30 in Budapest
    ["2026-11-10T08:00:00Z", "ma 9:00, késik", true],
    ["2026-11-10T13:30:00Z", "ma 14:30", false],
    ["2026-11-10T00:00:00Z", "ma", false], // a day without an hour is stored as UTC midnight
    ["2026-11-09T00:00:00Z", "tegnap óta késik", true],
  ])("%s -> %s", (iso, text, late) => expect(dueLabel(new Date(iso), now)).toEqual({ text, late }));
  it("a task due today is not late: it has a day, not an hour", () => {
    expect(dueLabel(new Date("2026-11-09T23:00:00Z"), now, true)).toEqual({ text: "ma", late: false });
  });
});

describe("the next call", () => {
  const at = new Date("2026-12-22T12:58:00Z"); // 13:58 in Budapest
  const late = { id: 1 } as TodayLead;
  const call = (due: string, booked = true) => ({ taskId: 9, due: new Date(due), booked, leadId: 2, lead: { id: 2 } }) as never;
  it.each([
    ["an agreed 14:00 call goes before a late lead at 13:58", call("2026-12-22T13:00:00Z"), 0],
    ["an agreed 17:00 call waits behind it", call("2026-12-22T16:00:00Z"), 1],
    ["a call nobody agreed a time for waits behind it", call("2026-12-22T13:00:00Z", false), 1],
  ])("%s", (_n, c, place) => expect(callOrder([late], [c], at).indexOf(c)).toBe(place));
  it.each([
    ["2026-12-23T13:00:00Z", "holnap 14:00"], ["2027-01-15T08:00:00Z", "jan. 15. 9:00"],
  ])("a call due %s never reads as today", (iso, text) => expect(dueLabel(new Date(iso), at)).toEqual({ text, late: false }));
});
