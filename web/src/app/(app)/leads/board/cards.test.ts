import { describe, expect, it } from "vitest";
import { DEFAULT_TRANSITIONS } from "@/lib/leads/lifecycle";
import { DEFAULT_LEAD_STATUSES } from "@/lib/leads/statuses";
import { aboutOf, movesOf, wordOf } from "./cards";

const moves = (status: string | null, kind: Parameters<typeof movesOf>[0]["kind"]) => movesOf({ status, kind }, DEFAULT_LEAD_STATUSES, DEFAULT_TRANSITIONS).map((m) => [m.kind, m.label]);
const word = (o: Partial<Parameters<typeof wordOf>[0]>) => wordOf({ status: "contacting", kind: "working", paused: false, conflict: false, saidNo: false, ...o }, DEFAULT_LEAD_STATUSES);

describe("a card of the board", () => {
  it("may go wherever the rules of the business let it, also within its column", () => {
    expect(moves("new", "new")).toEqual([["working", "Calling"], ["working", "Meeting booked"], ["qualified", "Qualified"], ["lost", "Lost"]]);
    expect(moves("contacting", "working")).toEqual([["working", "Meeting booked"], ["qualified", "Qualified"], ["lost", "Lost"]]);
    expect(moves("offer_sent", "offer")).toEqual([["working", "Calling"], ["qualified", "Demo booked"], ["lost", "Lost"]]);
    expect(moves(null, "new")).toEqual(moves("new", "new"));
  });
  it("is moved to 'Offer sent' only when an offer is out, paused only with a date, and never to accepted", () => {
    expect(moves("qualified", "qualified")).toEqual([["working", "Calling"], ["lost", "Lost"]]);
    expect(moves("qualified", "offer")).toContainEqual(["offer", "Offer sent"]);
    expect(moves("won", "accepted")).toEqual([]);
    expect(moves("lost", "lost")).toEqual([["new", "New"]]);
  });
  it("says its own stage where the column says less", () => {
    expect([word({}), word({ status: "discovery_booked" }), word({ status: "qualified", kind: "qualified" }), word({ status: "demo_booked", kind: "qualified" }), word({ status: "new", kind: "new" })])
      .toEqual(["Calling", "Meeting booked", null, "Demo booked", null]);
    expect([word({ status: "recall", paused: true }), word({ conflict: true }), word({ saidNo: true }), word({ status: "deleted", kind: "new" })]).toEqual(["Paused", "Check the stage", "Said no?", null]);
  });
  it("a column says what happens in each stage that stands in it", () => {
    const stages = DEFAULT_LEAD_STATUSES.map((s) => (s.key === "contacting" ? { ...s, description: "Hívjuk." } : s.key === "recall" ? { ...s, description: "Vár." } : s));
    expect(aboutOf("working", stages)).toEqual([{ label: "Calling", text: "Hívjuk." }]);
    expect(aboutOf("qualified", stages)).toEqual([]);
  });
});
