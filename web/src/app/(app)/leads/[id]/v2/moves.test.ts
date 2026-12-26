import { describe, expect, it } from "vitest";
import { nextMoves } from "@/lib/leads/next-move";
import { placeMoves } from "./moves";

const facts = { out: null, outs: [], draft: null, visits: [], demos: [], demoWorkId: null, hasPhone: true, hasEmail: true };
const offer = { id: 7, number: "AJ-7", net: 480_000 };
const keys = (ms: { key: string }[]) => ms.map((m) => m.key);

describe("where the moves of a stage stand", () => {
  it("a new one: calling is in the band, so the offer is the button of the header", () => {
    const m = placeMoves(nextMoves("new", facts));
    expect([m.main?.key, keys(m.quiet), keys(m.menu)]).toEqual(["offer", [], ["pause"]]);
  });
  it("with an offer out the yes comes first, and every other step is in the menu too", () => {
    const m = placeMoves(nextMoves("offer_sent", { ...facts, out: offer, outs: [offer] }));
    expect([m.main?.key, keys(m.quiet), keys(m.menu)]).toEqual(["accept", ["offer"], ["offer", "offer-demo", "pause"]]);
  });
  it("no step of a stage gets lost between the header, the menu and the band", () => {
    for (const stage of ["new", "contacting", "recall", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done", "lost", "own_stage"]) {
      const all = nextMoves(stage, { ...facts, out: offer, outs: [offer], draft: stage === "qualified" ? { ...offer, id: 8 } : null });
      const placed = placeMoves(all);
      const steps = [all.main!, ...all.quiet, ...all.more].filter((x) => !["call", "email", "contact", "schedule"].includes(x.kind));
      expect(new Set(keys([...(placed.main ? [placed.main] : []), ...placed.menu]))).toEqual(new Set(keys(steps)));
    }
  });
  it("one that ended has no button", () => {
    expect(placeMoves(nextMoves("won", facts))).toEqual({ main: null, quiet: [], menu: [] });
  });
});
