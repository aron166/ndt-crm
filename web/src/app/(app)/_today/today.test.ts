import { describe, expect, it } from "vitest";
import { askedText, buildToday, callOrder, dueFirst, dueLabel, type TodayLead } from "./today";

// 2026-11-10 12:00 Budapest = 11:00Z
const now = new Date("2026-11-10T11:00:00Z");
const lead = (id: number, due: string | null): TodayLead => ({
  id, name: `Minta ${id}`, personName: null, role: null, town: null, phone: null, tier: null, attempts: 0,
  nextAction: null, nextDue: due ? new Date(due) : null, status: "new", asked: null,
});
const callback = (taskId: number, leadId: number, due: string, booked = true) =>
  ({ taskId, due: new Date(due), lead: lead(leadId, due), leadId, booked, title: `Hívás ${taskId}`, href: `/leads/${leadId}` });

describe("buildToday", () => {
  it("late ones first, the oldest on top as in Sales, then today's; what is late for more than a week comes after them all", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-10T14:00:00Z"), lead(2, "2026-11-09T09:00:00Z"), lead(3, "2026-11-02T09:00:00Z"), lead(4, "2026-11-08T08:00:00Z"), lead(5, "2026-11-03T09:00:00Z"), lead(6, "2026-10-01T09:00:00Z")],
      callbacks: [],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([5, 4, 2, 1, 6, 3]);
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

  it("hides the call task of a due lead, keeps every other call, one row per lead (the oldest)", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-09T09:00:00Z")],
      callbacks: [
        callback(21, 1, "2026-11-09T09:00:00Z", false), callback(24, 99, "2026-11-09T09:00:00Z", false),
        callback(25, 99, "2026-11-08T09:00:00Z", false), { ...callback(26, 0, "2026-11-01T09:00:00Z", false), leadId: null },
      ],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([1]);
    expect(r.callbacks.map((c) => c.taskId)).toEqual([25, 26]);
  });

  it("a lifecycle call due later today does not move the lead out of the due leads", () => {
    const r = buildToday({ leads: [lead(1, "2026-11-10T14:00:00Z")], callbacks: [callback(21, 1, "2026-11-10T14:00:00Z", false)] }, now);
    expect(r).toMatchObject({ leads: [{ id: 1 }], callbacks: [] });
  });

  it("a late step does not hide behind a call booked for later today: both stand there", () => {
    const r = buildToday({ leads: [lead(1, "2026-11-09T00:00:00Z")], callbacks: [callback(21, 1, "2026-11-09T09:00:00Z", false), callback(22, 1, "2026-11-10T14:00:00Z")] }, now);
    expect([r.leads.map((l) => l.id), r.callbacks.map((c) => c.taskId)]).toEqual([[1], [22]]);
  });

  // 12:00 in Budapest; an agreed call at 11:59 and at 12:01.
  const other = (due: string, step = "Ajánlat összeállítása és kiküldése") => ({ ...lead(1, due), nextAction: step });
  it.each([["2026-11-10T11:01:00Z", "still ahead"], ["2026-11-10T10:59:00Z", "missed by a minute"]])("an agreed call (%s, %s) stands beside a step that is no call, late or not", (at) => {
    for (const l of [other("2026-11-09T00:00:00Z"), other("2026-11-10T00:00:00Z"), other("2026-11-10T14:00:00Z", "Demó")]) {
      const r = buildToday({ leads: [l], callbacks: [callback(21, 1, at)] }, now);
      expect([r.leads.map((x) => x.id), r.callbacks.map((c) => c.taskId)]).toEqual([[1], [21]]);
    }
  });

  it("nor does a call to make that nobody agreed an hour for; two of them are one row, the agreed one", () => {
    const l = other("2026-11-09T00:00:00Z"), free = callback(20, 1, "2026-11-08T09:00:00Z", false), agreed = callback(21, 1, "2026-11-10T09:00:00Z");
    expect(buildToday({ leads: [l], callbacks: [free] }, now).callbacks.map((c) => c.taskId)).toEqual([20]);
    expect(buildToday({ leads: [l], callbacks: [free, agreed] }, now).callbacks.map((c) => c.taskId)).toEqual([21]);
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
    ["2026-11-07T09:00:00Z", "3 days late", true],
    ["2026-11-09T22:30:00Z", "1 day late", true], // 23:30 in Budapest
    ["2026-11-10T08:00:00Z", "today 09:00, late", true],
    ["2026-11-10T13:30:00Z", "today 14:30", false],
    ["2026-11-10T00:00:00Z", "today", false], // a day without an hour is stored as UTC midnight
    ["2026-11-09T00:00:00Z", "1 day late", true],
  ])("%s -> %s", (iso, text, late) => expect(dueLabel(new Date(iso), now)).toEqual({ text, late }));
  it("a task due today is not late: it has a day, not an hour", () => {
    expect(dueLabel(new Date("2026-11-09T23:00:00Z"), now, true)).toEqual({ text: "today", late: false });
  });
});

describe("the next call", () => {
  const at = new Date("2026-12-22T12:58:00Z"); // 13:58 in Budapest
  const late = { id: 1, nextDue: new Date("2026-12-21T09:00:00Z") } as TodayLead;
  const call = (due: string, booked = true) => ({ taskId: 9, due: new Date(due), booked, leadId: 2, lead: { id: 2 } }) as never;
  it.each([
    ["an agreed 14:00 call goes before a late lead at 13:58", call("2026-12-22T13:00:00Z"), 0],
    ["an agreed 17:00 call waits behind it", call("2026-12-22T16:00:00Z"), 1],
    ["a call nobody agreed a time for waits behind it", call("2026-12-22T13:00:00Z", false), 1],
  ])("%s", (_n, c, place) => expect(callOrder([late], [c], at).indexOf(c)).toBe(place));
  it.each([
    ["2026-12-23T13:00:00Z", "tomorrow 14:00"], ["2027-01-15T08:00:00Z", "15 Jan 09:00"],
  ])("a call due %s never reads as today", (iso, text) => expect(dueLabel(new Date(iso), at)).toEqual({ text, late: false }));
  it("is the one that waits longest, whether it stands as a lead or as a call to make; an old backlog waits behind this week", () => {
    const [week, day, old] = [call("2026-12-18T09:00:00Z", false), call("2026-12-22T00:00:00Z", false), call("2026-12-01T09:00:00Z", false)];
    expect(callOrder([late], [old, day, week], at)).toEqual([week, late, day, old]);
  });
});

describe("dueFirst", () => {
  const midnight = new Date("2026-11-09T23:00:00Z"), mark = (id: number, due: string) => ({ id, due: new Date(due) });
  it("today's apart from the late ones; of those this week's first, the oldest on top, then the backlog from its newest end", () => {
    const r = dueFirst([mark(1, "2026-10-01T09:00:00Z"), mark(2, "2026-11-09T09:00:00Z"), mark(3, "2026-11-10T00:00:00Z"), mark(4, "2026-11-01T09:00:00Z"), mark(5, "2026-11-04T09:00:00Z")], midnight, now);
    expect([r.today.map((m) => m.id), r.late.map((m) => m.id)]).toEqual([[3], [5, 2, 4, 1]]);
  });
});
