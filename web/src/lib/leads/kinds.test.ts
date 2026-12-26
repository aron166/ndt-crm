import { describe, expect, it } from "vitest";
import { ALL_STAGES } from "./lifecycle";
import { contradicts, isClosed, isKind, kindOf, kindTargets, lastJobEnd, stoodAt, wakeStage } from "./kinds";

const at = (d: number) => new Date(2026, 11, d);
const move = (fromStatus: string | null, toStatus: string, d: number, event = "x") => ({ fromStatus, toStatus, event, at: at(d) });

describe("the stages of an opportunity", () => {
  it.each([
    ["new", "new"], ["contacting", "working"], ["discovery_booked", "working"], ["qualified", "qualified"], ["recall", "working"],
    ["offer_sent", "offer"], ["demo_booked", "qualified"], ["demo_done", "qualified"], ["ordered", "accepted"], ["won", "accepted"], ["lost", "lost"],
  ])("%s stands at %s", (status, kind) => expect(kindOf({ status })).toBe(kind));
  it("every stored stage has a place", () => { for (const s of ALL_STAGES) expect(isKind(kindOf({ status: s }))).toBe(true); });
  it("one with no stage, or a deleted one, is new", () => {
    expect(kindOf({ status: null })).toBe("new");
    expect(kindOf({ status: "gone" })).toBe("new");
  });
  it("an offer that went out is the stage, also while calling or around a demo, but not after a yes or a no", () => {
    for (const status of ["contacting", "demo_booked", "demo_done"]) expect(kindOf({ status, offerOut: true })).toBe("offer");
    expect(kindOf({ status: "ordered", offerOut: true })).toBe("accepted");
    expect(kindOf({ status: "contacting", outcome: "lost", offerOut: true })).toBe("lost");
  });
  it("only a yes and a no close it: how far the job is, the sale does not know", () => {
    expect((["new", "working", "qualified", "offer", "accepted", "lost"] as const).map((kind) => isClosed({ kind }))).toEqual([false, false, false, false, true, true]);
  });
  it("never calls it accepted because of the outcome alone, and says that the two disagree", () => {
    expect(kindOf({ status: "contacting", outcome: "won" })).toBe("working");
    expect(contradicts({ status: "contacting", outcome: "won" })).toBe(true);
    expect(contradicts({ status: "won", outcome: "won" })).toBe(false);
    expect(contradicts({ status: "new", outcome: "open" })).toBe(false);
  });
  it("offers one move per stage, never the stage it stands at and never a pause", () => {
    expect(kindTargets("new", ["contacting", "discovery_booked", "qualified", "recall", "lost"]))
      .toEqual([{ stage: "contacting", kind: "working" }, { stage: "qualified", kind: "qualified" }, { stage: "lost", kind: "lost" }]);
  });
});

describe("a pause does not take the stage away", () => {
  const paused = [move(null, "new", 1), move("new", "qualified", 2), move("qualified", "recall", 3)];
  it("stands where it stood while it is paused, and after its date came", () => {
    expect(kindOf({ status: "recall", stood: stoodAt(paused) })).toBe("qualified");
    expect(kindOf({ status: "contacting", stood: stoodAt([...paused, move("recall", "contacting", 4, "recall_date_reached")]) })).toBe("qualified");
  });
  it("a real move after it counts again", () => {
    const moved = [...paused, move("recall", "contacting", 4, "recall_date_reached"), move("contacting", "offer_sent", 5)];
    expect(stoodAt(moved)).toBeNull();
    expect(kindOf({ status: "contacting", stood: stoodAt([...paused, move("recall", "contacting", 4, "inbound_received")]) })).toBe("working");
  });
  it("paused twice keeps the first stage", () => expect(stoodAt([...paused, move("recall", "contacting", 4, "recall_date_reached"), move("contacting", "recall", 5)])).toBe("qualified"));
  it("a stage it no longer has says nothing", () => expect(kindOf({ status: "ordered", stood: "qualified" })).toBe("accepted"));
});

describe("a lead from before jobs had their own record", () => {
  const first = [move("offer_sent", "ordered", 1, "offer_accepted"), move("ordered", "ordered", 2, "work_completed")];
  it("offers from before the last job ended belong to that job", () => {
    expect(lastJobEnd(first)).toBeNull();
    expect(lastJobEnd([...first, move("ordered", "won", 3)])).toBeNull();
    expect(lastJobEnd([...first, move("ordered", "contacting", 5)])).toEqual(at(5));
    expect(lastJobEnd([...first, { ...move("ordered", "demo_booked", 5), event: "job_split" }])).toBeNull(); // the order got its own record, the round goes on
    expect(lastJobEnd([move("offer_sent", "lost", 6)])).toEqual(at(6));
  });
});

it("a paused one goes on where it stood; a planned demo is off, and before an offer is due we are still working on it", () => {
  expect(["qualified", "offer_sent", "demo_done", "demo_booked", "new", "discovery_booked", null].map(wakeStage))
    .toEqual(["qualified", "offer_sent", "demo_done", "qualified", "contacting", "contacting", "contacting"]);
});
