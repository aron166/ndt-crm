import { describe, expect, it } from "vitest";
import { ALL_STAGES } from "./lifecycle";
import { contradicts, isKind, kindOf, kindTargets, workDone } from "./kinds";

const at = (d: number) => new Date(2026, 11, d);

describe("six stages", () => {
  it.each([
    ["new", "new"], ["contacting", "contact"], ["discovery_booked", "contact"], ["qualified", "contact"], ["recall", "contact"],
    ["offer_sent", "offer"], ["demo_booked", "contact"], ["demo_done", "contact"], ["ordered", "ordered"], ["won", "paid"], ["lost", "lost"],
  ])("%s stands at %s", (status, kind) => expect(kindOf({ status })).toBe(kind));
  it("every stored stage has a place", () => { for (const s of ALL_STAGES) expect(isKind(kindOf({ status: s }))).toBe(true); });
  it("a lead with no stage, or a deleted one, is new", () => {
    expect(kindOf({ status: null })).toBe("new");
    expect(kindOf({ status: "gone" })).toBe("new");
  });
  it("a signed-off order is done, a demo with a price out is an offer, a lost lead is lost whatever its stage", () => {
    expect(kindOf({ status: "ordered", workDone: true })).toBe("done");
    expect(kindOf({ status: "demo_done", offerOut: true })).toBe("offer");
    expect(kindOf({ status: "contacting", outcome: "lost" })).toBe("lost");
  });
  it("never calls a lead paid because of the outcome alone, and says that the two disagree", () => {
    expect(kindOf({ status: "contacting", outcome: "won" })).toBe("contact");
    expect(contradicts({ status: "contacting", outcome: "won" })).toBe(true);
    expect(contradicts({ status: "won", outcome: "won" })).toBe(false);
    expect(contradicts({ status: "new", outcome: "open" })).toBe(false);
  });
  it("a second order does not inherit the first sign-off", () => {
    const first = [
      { fromStatus: "offer_sent", toStatus: "ordered", event: "offer_accepted", at: at(1) },
      { fromStatus: "ordered", toStatus: "ordered", event: "work_completed", at: at(2) },
    ];
    expect(workDone(first)).toBe(true);
    expect(workDone([...first, { fromStatus: "ordered", toStatus: "contacting", event: "inbound_received", at: at(3) }, { fromStatus: "contacting", toStatus: "ordered", event: "offer_accepted", at: at(4) }])).toBe(false);
  });
  it("offers one move per stage and never the stage it stands at", () => {
    expect(kindTargets("new", ["contacting", "discovery_booked", "qualified", "recall", "lost"])).toEqual([{ stage: "contacting", kind: "contact" }, { stage: "lost", kind: "lost" }]);
  });
});
