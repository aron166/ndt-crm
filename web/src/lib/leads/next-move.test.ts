import { describe, expect, it } from "vitest";
import { bookingEvent, bookingFor, bookingKinds, callbackChoices, nextMoves, heldVisit, offerLabel, openVisits, pauseChoices, type MoveFacts, type OfferRef } from "./next-move";
import { DEFAULT_TRANSITIONS } from "./lifecycle";

const facts: MoveFacts = { hasPhone: true, hasEmail: true, out: null, outs: [], draft: null, visits: [], demos: [], demoWorkId: null };
const labels = (stage: string, f: Partial<MoveFacts> = {}) => {
  const m = nextMoves(stage, { ...facts, ...f });
  return [m.main?.label ?? null, ...m.quiet.map((q) => q.label)];
};
const V1: OfferRef = { id: 1, number: "AJ-1", net: 480_000 }, V2: OfferRef = { id: 2, number: "AJ-2", net: 390_000 };
const DRAFT = { draft: V1 }, SENT = { out: V1, outs: [V1] }, REVISED = { out: V1, outs: [V1], draft: V2 };
const all = (stage: string, f: Partial<MoveFacts> = {}) => { const m = nextMoves(stage, { ...facts, ...f }); return [...(m.main ? [m.main] : []), ...m.quiet, ...m.more]; };
const STAGES = ["new", "contacting", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done", "recall", "lost"];

describe("nextMoves", () => {
  it.each<[string, Partial<MoveFacts>, string]>([
    ["new", {}, "Call"],
    ["contacting", {}, "Call"],
    ["recall", {}, "Call"],
    ["qualified", {}, "Create an offer"],
    ["qualified", DRAFT, "I sent it"],
    ["contacting", DRAFT, "I sent it"],
    ["offer_sent", SENT, "Call"],
    ["offer_sent", REVISED, "I sent it"],
    ["demo_booked", REVISED, "I sent it"],
    ["demo_done", DRAFT, "I sent it"],
    ["contacting", SENT, "The offer already went out"],
    ["qualified", SENT, "The offer already went out"],
    ["sajat_szakasz", {}, "Call"],
    ["demo_booked", {}, "Demo held"],
    ["demo_done", {}, "Call"],
    ["demo_booked", { demoWorkId: 6 }, "Open the demo"],
    ["lost", {}, "Reopen"],
  ])("%s %o: %s", (stage, f, label) => expect(labels(stage, f)[0]).toBe(label));

  it("every open stage has one main move and at most two quiet ones, all different", () => {
    for (const stage of STAGES) {
      const list = labels(stage);
      expect(list[0], stage).toBeTruthy();
      expect(list.length, stage).toBeLessThanOrEqual(3);
      expect(new Set(list).size, stage).toBe(list.length);
    }
  });

  it("after the yes nothing is left to do on the sale: the job asks for the rest", () => {
    for (const stage of ["won", "ordered"]) for (const f of [{}, SENT, REVISED]) expect(all(stage, f), stage).toEqual([]);
  });

  it("a demo is offered from where a price is due or out, and opens the form on a demo", () => {
    for (const stage of ["qualified", "offer_sent"]) expect(all(stage).find((m) => m.key === "offer-demo"), stage).toMatchObject({ kind: "offer", demo: true, label: "Offer a demo" });
    expect(all("new").some((m) => m.demo)).toBe(false);
    // One is agreed already: its time and its end are on its own page.
    expect(all("demo_booked", { demoWorkId: 6 }).filter((m) => m.demo || m.kind === "booking")).toEqual([]);
  });

  it("with two offers in hand 'Accepted' names none: the question asks which", () => {
    expect(all("offer_sent", { out: V2, outs: [V2, V1] }).find((m) => m.kind === "accept")?.hint).toBe("2 offers are out");
    expect(offerLabel({ id: 3, number: "AJ-3", net: 0, demo: true })).toBe("demo, AJ-3, free");
  });

  it("a draft never hides the call, and an offer that is out can be revised at every stage that waits for the answer", () => {
    for (const stage of ["new", "contacting", "qualified", "offer_sent", "demo_booked", "demo_done"]) expect(labels(stage, DRAFT), stage).toContain("Call");
    for (const stage of ["offer_sent", "demo_booked", "demo_done"]) expect(all(stage, SENT).map((m) => m.label), stage).toContain("New offer");
  });

  it("'Accepted' names the offer that is out, never the draft, and is missing while nothing went out", () => {
    for (const stage of ["offer_sent", "demo_done"]) {
      for (const f of [SENT, REVISED]) expect(all(stage, f).find((m) => m.kind === "accept")?.hint?.replace(/\s/g, " "), stage).toBe("AJ-1, net 480,000 Ft");
      expect(all(stage, DRAFT).some((m) => m.kind === "accept"), stage).toBe(false);
    }
  });

  it("writing a mail and planning a call are reachable at every open stage", () => {
    for (const stage of STAGES.filter((s) => s !== "lost")) for (const f of [{}, DRAFT, SENT, REVISED]) {
      expect(all(stage, f).map((m) => m.kind), stage).toEqual(expect.arrayContaining(["email", "schedule"]));
    }
  });

  it("without a phone number it never offers a call, and asks for the number when there is no e-mail either", () => {
    for (const stage of STAGES) expect(labels(stage, { hasPhone: false })).not.toContain("Call");
    expect(labels("new", { hasPhone: false })[0]).toBe("Write an email");
    expect(labels("new", { hasPhone: false, hasEmail: false })[0]).toBe("Add a phone number");
  });

  it("every event exists in the stage rules, with the right target", () => {
    for (const stage of STAGES) {
      for (const f of [{}, DRAFT, SENT, REVISED]) {
        for (const x of all(stage, f)) {
          if (x.event) expect(DEFAULT_TRANSITIONS.find((t) => t.from === stage && t.event === x.event)?.to, `${stage}/${x.event}`).toBe(x.to);
        }
      }
    }
  });
});

describe("the open visits", () => {
  const NOW = 1_000, visit = { id: 5, at: 2_000 }, demo = { id: 6, at: 2_000 }, f = { visits: [visit], demos: [demo] };
  const old = (stage: string, kind: Parameters<typeof openVisits>[1], now = NOW) => openVisits(stage, kind, f, now).old;
  it("a new time takes the place of the visit the stage waits for, also a missed one", () => {
    expect(old("discovery_booked", "job")).toBe(visit);
    expect(old("discovery_booked", "job", 3_000)).toBe(visit);
    expect(old("demo_booked", "single_machine_demo", 3_000)).toBe(demo);
  });
  it("in the other stages one that is still ahead is moved, never doubled; one whose time passed may have taken place", () => {
    for (const stage of ["qualified", "offer_sent", "recall", "demo_done"]) {
      expect(old(stage, "multi_unit_demo"), stage).toBe(demo);
      expect(old(stage, "single_machine_demo", 3_000), stage).toBeNull();
    }
  });
  it("names the others that are still ahead: they stay", () => {
    const visits = [{ id: 9, at: 5_000 }, visit, { id: 1, at: 500 }];
    expect(openVisits("discovery_booked", "job", { visits, demos: [] }, NOW)).toEqual({ old: visits[0], keep: [5] });
  });
  it("a visit at somebody's home is a site visit: it moves that one and never a demo", () => {
    expect(openVisits("qualified", "private", f, NOW)).toEqual({ old: visit, keep: [] });
    expect(openVisits("qualified", "private", { visits: [], demos: [demo] }, NOW)).toEqual({ old: null, keep: [] });
  });
  it("the one that was held is the latest that starts today or earlier, by the Budapest day", () => {
    const at = (iso: string, id: number) => ({ id, at: Date.parse(iso) });
    const now = Date.parse("2027-01-12T08:00:00Z");
    const later = at("2027-01-12T22:59:00Z", 3), next = at("2027-01-12T23:01:00Z", 4), missed = at("2027-01-09T09:00:00Z", 2);
    expect(heldVisit([next, later, missed], now)).toBe(later);
    expect(heldVisit([next, missed], now)).toBe(missed);
    expect(heldVisit([next], now)).toBeNull();
  });
  it("'Demo held' names the demo it closes, and none that is on another day", () => {
    const now = Date.parse("2027-01-12T15:00:00Z"), today = { id: 3, at: Date.parse("2027-01-12T09:00:00Z") }, next = { id: 4, at: now + 8 * 86_400_000 };
    expect(nextMoves("demo_booked", { ...facts, demos: [next, today] }, now).main).toMatchObject({ key: "demo-done", visitId: 3, hint: expect.stringContaining("10:00") });
    expect(nextMoves("demo_booked", { ...facts, demos: [next] }, now).main).not.toHaveProperty("visitId");
  });
});

describe("bookingEvent", () => {
  it("any demo moves a stage that waits for a demo; a site visit does not", () => {
    const b = { kind: "single_machine_demo", event: "demo_booked" } as const;
    expect(bookingEvent(b, "multi_unit_demo", false)).toBe("demo_booked");
    expect(bookingEvent(b, "job", false)).toBeUndefined();
    expect(bookingEvent(b, "job", true)).toBe("demo_booked");
    expect(bookingEvent({ kind: "job" }, "job", true)).toBeUndefined();
  });
  it("after a call on an offer that is out a site visit is not offered: the call would move the lead to the demo", () => {
    expect(bookingKinds(bookingFor("offer_sent"), true)).toEqual(["multi_unit_demo", "single_machine_demo"]);
    expect(bookingKinds(bookingFor("offer_sent"), false)).toContain("job");
    expect(bookingKinds(bookingFor("contacting"), true)).toContain("job");
  });
});

describe("bookingFor", () => {
  it("books the first visit early on, and a demo once an offer is in play", () => {
    expect(bookingFor("contacting")).toMatchObject({ kind: "job", event: "call_meeting_booked" });
    expect(bookingFor("offer_sent")).toEqual({ kind: "single_machine_demo", event: "demo_booked", to: "demo_booked" });
  });
});

describe("callbackChoices", () => {
  const days = (iso: string) => callbackChoices(new Date(iso)).map((c) => `${c.label} ${c.day} ${c.time}`);
  it("morning: today is still a choice", () => {
    expect(days("2026-11-10T08:00:00Z")).toEqual([
      "Today 15:00 2026-11-10 15:00", "Tomorrow 9:00 2026-11-11 09:00", "In a week 2026-11-17 09:00", "In a month 2026-12-10 09:00",
    ]);
  });
  it("Friday evening: the next choice is Monday, never a weekend", () => {
    expect(days("2026-11-13T18:00:00Z")).toEqual([
      "Monday 9:00 2026-11-16 09:00", "In a week 2026-11-20 09:00", "In a month 2026-12-14 09:00",
    ]);
  });
});

describe("pause", () => {
  it("can be done from every open stage, waits in the menu, and a paused one can go on", () => {
    for (const stage of ["new", "contacting", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done"]) {
      expect(nextMoves(stage, facts).more.map((m) => m.kind), stage).toContain("pause");
    }
    const paused = nextMoves("recall", facts);
    expect(paused.quiet[0]).toMatchObject({ kind: "resume", label: "Resume now" });
    for (const stage of ["lost", "won"]) expect(all(stage).some((m) => m.kind === "pause"), stage).toBe(false);
  });
  it("offers working days, and the end of a shorter month", () => {
    expect(pauseChoices(new Date("2027-08-31T10:00:00Z"))).toEqual([
      { label: "2 weeks", day: "2027-09-14" }, { label: "1 month", day: "2027-09-30" }, { label: "3 months", day: "2027-11-30" }, { label: "6 months", day: "2028-02-29" },
    ]);
    expect(pauseChoices(new Date("2026-12-26T10:00:00Z"))[1].day).toBe("2027-01-26");
  });
});
