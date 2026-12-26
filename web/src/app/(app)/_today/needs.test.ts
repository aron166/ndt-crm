import { describe, expect, it } from "vitest";
import type { WorkRow } from "@/lib/work/read";
import { needsOf, shownOf, stepType, whenOf, withoutName, type Need, type TodayTask } from "./needs";
import { buildToday, type TodayCallback, type TodayLead } from "./today";

// 2026-11-10 12:00 Budapest
const now = new Date("2026-11-10T11:00:00Z");
const lead = (id: number, due: string, nextAction: string | null = "Első hívás"): TodayLead => ({
  id, name: `Minta ${id}`, personName: null, role: null, town: null, phone: "+36 30 000 0000", tier: null, attempts: 0, nextAction, nextDue: new Date(due), status: "new", asked: null,
});
const call = (taskId: number, due: string, booked: boolean): TodayCallback => ({ taskId, due: new Date(due), lead: lead(taskId, due), leadId: null, booked, title: `Visszahívás: Minta ${taskId}`, href: `/companies/${taskId}` });
const job = (id: number, due: string, step: string): WorkRow => ({ id, leadId: 1, title: "Födém", kind: "service", customer: `Cég ${id}`, person: null, owner: null, ownerId: null, net: 390_000, place: "done", label: "", step, due: new Date(due), finished: false, acceptedAt: now, endedAt: null, invoicedAt: null, invoiceNumber: null, paymentDue: null, paidAt: null });
const task = (id: number, due: string, t: Partial<TodayTask> = {}): TodayTask => ({ id, title: `Levél ${id}`, type: "email", due: new Date(due), startsAt: null, context: null, href: `/tasks/${id}`, leadId: null, companyId: null, personId: null, ...t });
const keys = (rows: Need[]) => rows.map((r) => r.key);

describe("needsOf", () => {
  const all = {
    leads: [lead(1, "2026-11-09T09:00:00Z"), lead(2, "2026-11-10T08:00:00Z", "Ajánlat összeállítása és kiküldése"), lead(3, "2026-11-10T15:00:00Z", "Demó"), lead(4, "2026-11-10T00:00:00Z")],
    callbacks: [call(5, "2026-11-10T13:00:00Z", true), call(6, "2026-11-10T00:00:00Z", false)],
    jobs: [job(7, "2026-11-10T14:00:00Z", "On site"), job(8, "2026-11-06T00:00:00Z", "Check the payment")],
    tasks: [task(9, "2026-11-10T09:00:00Z"), task(10, "2026-11-10T10:00:00Z", { type: "meeting", startsAt: new Date("2026-11-10T12:30:00Z") }), task(11, "2026-11-10T08:00:00Z", { leadId: 2, title: "Ajánlat összeállítása és kiküldése: Minta 2", context: "Minta 2" })],
  };
  const r = needsOf(all, new Map([[1, 180_000]]), now);

  it("the call on top of the order takes the large place, everything else stands in one group", () => {
    expect(r.next).toMatchObject({ key: "l1", amount: 180_000, late: true, verb: { do: "call" } });
    expect(keys(r.calls)).toEqual(["l4", "c6"]);
    expect(keys(r.booked)).toEqual(["t10", "c5", "w7", "l3"]); // by the hour
    expect(keys(r.also)).toEqual(["w8", "l2", "t9"]); // late first, the oldest first; the task of l2's own step is not a second line
  });
  it("says what to do, once, in a word", () => {
    expect(r.also[0]).toMatchObject({ name: "Cég 8", what: "Check the payment", about: "Födém, Survey", when: "4 days late", verb: { label: "Mark paid" } });
    expect(r.also[2].verb).toMatchObject({ do: "done" });
    expect(r.calls[1]).toMatchObject({ name: "Minta 6", what: "Call back", href: "/companies/6" });
  });
  it("a missed booking is a call to make, not a booked one", () => {
    const m = needsOf({ leads: [lead(1, "2026-11-10T08:00:00Z")], callbacks: [call(5, "2026-11-10T09:00:00Z", true)], jobs: [], tasks: [] }, new Map(), now);
    expect([keys(m.calls), keys(m.booked)]).toEqual([["c5"], []]);
  });
  it("a missed agreed call stays the next call, with its number, beside a late offer of the same opportunity", () => {
    const callback = { ...call(5, "2026-11-10T10:59:00Z", true), leadId: 1 };
    const m = needsOf({ ...buildToday({ leads: [lead(1, "2026-11-09T00:00:00Z", "Ajánlat összeállítása és kiküldése")], callbacks: [callback] }, now), jobs: [], tasks: [] }, new Map(), now);
    expect(m.next).toMatchObject({ key: "c5", when: "11:59, late", verb: { do: "call", phone: "+36 30 000 0000" } });
    expect(keys(m.also)).toEqual(["l1"]);
  });
  it("what is late for more than a week stands in its own group, after this week's calls; alone it is the next call", () => {
    const old = [lead(1, "2026-10-20T09:00:00Z"), lead(2, "2026-11-01T09:00:00Z")];
    const m = needsOf({ leads: [...old, lead(3, "2026-11-08T09:00:00Z"), lead(4, "2026-11-10T00:00:00Z")], callbacks: [call(5, "2026-11-07T09:00:00Z", false)], jobs: [], tasks: [] }, new Map(), now);
    expect([m.next?.key, keys(m.calls), keys(m.old)]).toEqual(["c5", ["l3", "l4"], ["l1", "l2"]]);
    const only = needsOf({ leads: old, callbacks: [], jobs: [], tasks: [] }, new Map(), now);
    expect([only.next?.key, keys(only.calls), keys(only.old)]).toEqual(["l1", [], ["l2"]]);
  });
  it("a call nobody agreed an hour for is not late on its own day, and no hour is said", () => {
    const at = "2026-11-10T09:00:00Z", m = needsOf({ leads: [], callbacks: [call(5, at, false), call(6, at, true), call(7, "2026-11-09T09:00:00Z", false)], jobs: [], tasks: [] }, new Map(), now);
    expect([m.next!, ...m.calls].map((r) => [r.key, r.when, r.late])).toEqual([["c7", "1 day late", true], ["c6", "10:00, late", true], ["c5", "today", false]]);
  });
  it("a visit is one line, whatever its task is called", () => {
    const at = "2026-11-10T08:00:00Z", visit = (id: number, startsAt: string) => task(id, startsAt, { type: "meeting", startsAt: new Date(startsAt), leadId: 1, title: "Munka: Minta 1", context: "Minta 1" });
    const m = needsOf({ leads: [lead(1, at, "Helyszíni munka")], callbacks: [], jobs: [], tasks: [visit(2, at), visit(3, "2026-11-10T13:00:00Z")] }, new Map(), now);
    expect([keys(m.also), keys(m.booked)]).toEqual([["l1"], ["t3"]]);
  });
  it("the bill of a job that is not done yet is a payment to check", () => {
    const m = needsOf({ leads: [], callbacks: [], jobs: [job(8, "2026-11-06T00:00:00Z", "Check the payment, book a time tomorrow")], tasks: [] }, new Map(), now);
    expect(m.also[0]).toMatchObject({ when: "4 days late", late: true, verb: { label: "Mark paid" } });
  });
  it("the next step of a customer is done on their page", () => {
    const m = needsOf({ leads: [], callbacks: [], jobs: [], tasks: [task(1, "2026-11-10T09:00:00Z", { href: "/companies/3", context: "Cég 3" })] }, new Map(), now);
    expect(m.also[0].verb).toEqual({ do: "open", label: "Open" });
    expect(m.next).toBeNull();
  });
});

it.each([[null, "call"], ["Ajánlat készítés", "offer"], ["Ajánlat összeállítása és kiküldése", "offer"], ["Demó előkészítés", "task"], ["Elfogadta az ajánlatot", "task"], ["Ajánlat utánkövetés (2. nap)", "call"], ["Demó", "visit"], ["Demó utánkövetés (3. nap)", "call"], ["Helyszíni munka", "visit"], ["Valami saját lépés", "call"]] as const)("%s is a %s", (step, type) => expect(stepType(step)).toBe(type));
it("does not say a name twice", () => {
  expect(withoutName("Visszahívás: Minta Kft.", "Minta Kft.")).toBe("Visszahívás");
  expect(withoutName("Kérdés: ár", "Minta Kft.", null)).toBe("Kérdés: ár");
});
it.each([["2026-11-10T08:00:00Z", "09:00, late"], ["2026-11-10T13:30:00Z", "14:30"], ["2026-11-10T00:00:00Z", "today"], ["2026-11-08T00:00:00Z", "2 days late"]])("%s reads %s", (iso, text) => expect(whenOf(new Date(iso), now).when).toBe(text));

describe("shownOf", () => {
  const rows = (late: number, others: number) => [...Array(late + others).keys()].map((i) => ({ key: String(i), late: i < late }) as Need);
  it.each([[60, 0, 60, 0], [60, 12, 68, 4], [0, 9, 9, 0], [0, 10, 8, 2]])("%i late and %i others: %i shown, %i more", (l, o, shown, more) => {
    const r = shownOf(rows(l, o), false);
    expect([r.rows.length, r.more]).toEqual([shown, more]);
  });
  it("of an old backlog the first eight: it does not bury what comes after it", () => {
    const r = shownOf(rows(60, 0), false, true);
    expect([r.rows.length, r.more]).toEqual([8, 52]);
  });
  it("all when asked", () => expect(shownOf(rows(2, 30), true)).toMatchObject({ more: 0, rows: { length: 32 } }));
});
