import { describe, expect, it } from "vitest";
import { askedText, buildToday, dueLabel, type TodayLead } from "./today";

// 2026-11-10 12:00 Budapest = 11:00Z
const now = new Date("2026-11-10T11:00:00Z");
const lead = (id: number, due: string | null): TodayLead => ({
  id, name: `Minta ${id}`, personName: null, role: null, town: null, phone: null, tier: null, attempts: 0,
  nextAction: null, nextDue: due ? new Date(due) : null, status: "new", asked: null,
});
const callback = (taskId: number, leadId: number, due: string) => ({ taskId, due: new Date(due), lead: lead(leadId, due) });
const task = (id: number, type: string, leadId: number | null, due = "2026-11-09T09:00:00Z") =>
  ({ id, title: `Teszt ${id}`, type, due: new Date(due), leadId, context: null });

describe("buildToday", () => {
  it("puts the longest overdue lead first, then what is due today", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-10T14:00:00Z"), lead(2, "2026-11-09T09:00:00Z"), lead(3, "2026-11-02T09:00:00Z"), lead(4, "2026-11-10T08:00:00Z")],
      callbacks: [], tasks: [],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([3, 2, 4, 1]);
  });

  it("shows a lead once: booked for later today under the calls, a missed booking among the due leads", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-10T14:00:00Z"), lead(2, "2026-11-10T08:00:00Z")],
      callbacks: [callback(11, 1, "2026-11-10T14:00:00Z"), callback(12, 2, "2026-11-10T08:00:00Z")], tasks: [],
    }, now);
    expect(r.leads.map((l) => l.id)).toEqual([2]);
    expect(r.callbacks.map((c) => c.lead.id)).toEqual([1]);
  });

  it("keeps a missed booking whose lead is not in the list (parked in recall), earliest first", () => {
    const r = buildToday({ leads: [], callbacks: [callback(11, 7, "2026-11-10T14:00:00Z"), callback(12, 8, "2026-11-09T08:00:00Z")], tasks: [] }, now);
    expect(r.callbacks.map((c) => c.lead.id)).toEqual([8, 7]);
  });

  it("hides only the call task of a lead already on the page", () => {
    const r = buildToday({
      leads: [lead(1, "2026-11-09T09:00:00Z")], callbacks: [callback(11, 2, "2026-11-10T14:00:00Z")],
      tasks: [task(21, "call", 1), task(22, "call", 2), task(23, "email", 1), task(24, "call", 99), task(25, "call", null, "2026-11-01T09:00:00Z")],
    }, now);
    expect(r.tasks.map((t) => t.id)).toEqual([25, 23, 24]);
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
  ])("%s -> %s", (iso, text, late) => expect(dueLabel(new Date(iso), now)).toEqual({ text, late }));
  it("a task due today is not late: it has a day, not an hour", () => {
    expect(dueLabel(new Date("2026-11-09T23:00:00Z"), now, true)).toEqual({ text: "ma", late: false });
  });
});
