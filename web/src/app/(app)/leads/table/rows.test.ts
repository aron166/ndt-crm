import { describe, expect, it } from "vitest";
import { inScope, parseQuery, perKind, sortRows, sourceLabel, tableHref, type LeadRow } from "./rows";

const now = new Date("2026-12-22T10:00:00Z");
const row = (id: number, o: Partial<LeadRow> = {}): LeadRow => ({
  id, name: `Cég ${id}`, person: null, town: null, phone: null, kind: "working", pausedUntil: null, title: null, conflict: false, held: false, saidNo: false, wants: null, nextAction: null,
  nextDue: null, source: "Weboldal", campaign: null, value: null, offered: false, ownerId: 1, owner: "Áron", calls: 0, lastContact: null, created: now, closed: null, lostReason: null, ...o,
});
const ids = (rows: LeadRow[]) => rows.map((r) => r.id);
const q = (raw = {}) => parseQuery(raw);

describe("lead table", () => {
  const rows = [
    row(1, { nextDue: new Date("2026-12-21T10:00:00Z") }), row(2, { nextDue: new Date("2026-12-24T10:00:00Z") }),
    row(3, { kind: "accepted" }), row(4, { kind: "new", held: true }), row(5, { conflict: true }), row(6, { kind: "lost" }), row(7, { saidNo: true }),
  ];
  it("a waiting reply, a no to decide on and a closed lead are never on the working lists", () => {
    expect(ids(inScope(rows, q(), now))).toEqual([1, 2, 5]);
    expect(ids(inScope(rows, q({ show: "today" }), now))).toEqual([1]);
  });
  it("what needs a person is on the check list: waiting replies, contradictions and a no to decide on", () => expect(ids(inScope(rows, q({ show: "check" }), now))).toEqual([4, 5, 7]));
  it("closed holds accepted and lost, all holds everything", () => {
    expect(ids(inScope(rows, q({ show: "closed" }), now))).toEqual([3, 6]);
    expect(inScope(rows, q({ show: "all" }), now)).toHaveLength(7);
  });
  it("finds without accents, in any word order, and a phone in any format", () => {
    const some = [row(1, { name: "Építő Kft.", town: "Győr", phone: "+36 30 123 4567" }), row(2)];
    expect(ids(inScope(some, q({ q: "gyor epito" }), now))).toEqual([1]);
    expect(ids(inScope(some, q({ q: "06 30 123" }), now))).toEqual([1]);
  });
  it("an empty cell is last in both directions", () => {
    const some = [row(1), row(2, { value: 5 }), row(3, { value: 9 })];
    expect(ids(sortRows(some, "value", false))).toEqual([2, 3, 1]);
    expect(ids(sortRows(some, "value", true))).toEqual([3, 2, 1]);
  });
  it("counts and sums per stage", () => expect(perKind([row(1, { value: 5 }), row(2, { value: 7 })]).working).toEqual({ count: 2, value: 12 }));
  it("the address survives a round trip, and bad values fall back", () => {
    const t = q({ show: "all", kind: "offer", day: "mon", source: "Telefon", owner: "2", q: "híd", sort: "value", dir: "desc", lead: "7" });
    expect(parseQuery(Object.fromEntries(new URL(`http://x${tableHref(t)}`).searchParams))).toEqual(t);
    expect(tableHref(q({ show: "x", kind: "x", sort: "x", lead: "1e9" }))).toBe("/leads");
  });
  it("a day keeps the steps of that day, and a number over it is what it shows", () => {
    expect(ids(inScope(rows, q({ day: "late" }), now))).toEqual([1]);
    expect(ids(inScope(rows, q({ day: "thu" }), now))).toEqual([2]);
    expect(tableHref(q({ day: "thu" }), { kind: "offer" })).toBe("/leads?kind=offer&day=thu");
    expect(q({ day: "x" }).day).toBeNull();
  });
  it("closed ones stand in the order they ended, the last one first, and the open list keeps its own order", () => {
    const closed = q({ show: "closed" });
    const some = [row(1, { closed: new Date("2026-12-01") }), row(2, { closed: new Date("2026-12-09") }), row(3)];
    expect(ids(sortRows(some, closed.sort, closed.desc))).toEqual([2, 1, 3]);
    expect(tableHref(q(), { show: "closed" })).toBe("/leads?show=closed");
    expect(tableHref(closed, { show: "open" })).toBe("/leads");
    expect(tableHref(closed, { sort: "closed", desc: false })).toBe("/leads?show=closed&dir=asc");
    expect(tableHref(q({ sort: "value", dir: "desc" }), { show: "closed" })).toBe("/leads?show=closed&sort=value&dir=desc");
  });
  it("the old address of the closed ones opens them in the list", () => expect([q({ view: "closed" }).show, q({ view: "converted" }).show, q({ view: "queue" }).show]).toEqual(["closed", "closed", "open"]));
  it("a view saved before the new stages still opens its list", () => {
    expect([q({ kind: "contact" }).kind, q({ kind: "ordered" }).kind, q({ kind: "paid" }).kind]).toEqual(["working", "accepted", "accepted"]);
  });
  it("one name per door, an unknown one keeps its own", () => {
    expect([sourceLabel("explee", null), sourceLabel("Web", null), sourceLabel(null, "landing"), sourceLabel("vásár", null), sourceLabel(null, null)])
      .toEqual(["Email campaign", "Website", "Website", "vásár", "Unknown"]);
  });
});
