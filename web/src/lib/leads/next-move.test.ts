import { describe, expect, it } from "vitest";
import { acceptOnWin, bookingEvent, bookingFor, callbackChoices, endsJob, nextMoves, replacedVisit, type MoveFacts, type OfferRef, wonConfirm } from "./next-move";
import { DEFAULT_TRANSITIONS } from "./lifecycle";

const facts: MoveFacts = { hasPhone: true, hasEmail: true, offers: 0, out: null, draft: null, visitBooked: false, visit: null, demo: null, signed: false, invoiced: false, onSite: true };
const labels = (stage: string, f: Partial<MoveFacts> = {}) => {
  const m = nextMoves(stage, { ...facts, ...f });
  return [m.main?.label ?? null, ...m.quiet.map((q) => q.label)];
};
const V1: OfferRef = { id: 1, number: "AJ-1", net: 480_000 }, V2: OfferRef = { id: 2, number: "AJ-2", net: 390_000 };
const DRAFT = { offers: 1, draft: V1 }, SENT = { offers: 1, out: V1 }, REVISED = { offers: 2, out: V1, draft: V2 };
const all = (stage: string, f: Partial<MoveFacts> = {}) => { const m = nextMoves(stage, { ...facts, ...f }); return [...(m.main ? [m.main] : []), ...m.quiet, ...m.more]; };
const STAGES = ["new", "contacting", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done", "ordered", "recall", "lost"];

describe("nextMoves", () => {
  it.each<[string, Partial<MoveFacts>, string]>([
    ["new", {}, "Hívás"],
    ["contacting", {}, "Hívás"],
    ["recall", {}, "Hívás"],
    ["qualified", {}, "Ajánlat készítése"],
    ["qualified", DRAFT, "Elküldtem"],
    ["contacting", DRAFT, "Elküldtem"],
    ["qualified", { offers: 1 }, "Ajánlat készítése"],
    ["offer_sent", SENT, "Hívás"],
    ["offer_sent", REVISED, "Elküldtem"],
    ["demo_booked", REVISED, "Elküldtem"],
    ["demo_done", DRAFT, "Elküldtem"],
    ["contacting", SENT, "Az ajánlat már kiment"],
    ["qualified", SENT, "Az ajánlat már kiment"],
    ["sajat_szakasz", {}, "Hívás"],
    ["demo_booked", {}, "Demó megvolt"],
    ["demo_done", {}, "Hívás"],
    ["ordered", {}, "Időpont foglalása"],
    ["ordered", { visitBooked: true }, "Munka kész, aláíratás"],
    ["ordered", { visitBooked: true, signed: true }, "Számla kiküldve"],
    ["ordered", { signed: true, invoiced: true }, "Kifizette, lezárás"],
    ["ordered", { onSite: false }, "Számla kiküldve"],
    ["lost", {}, "Újranyitás"],
  ])("%s %o: %s", (stage, f, label) => expect(labels(stage, f)[0]).toBe(label));

  it("every open stage has one main move and at most two quiet ones, all different", () => {
    for (const stage of STAGES) {
      const list = labels(stage);
      expect(list[0], stage).toBeTruthy();
      expect(list.length, stage).toBeLessThanOrEqual(3);
      expect(new Set(list).size, stage).toBe(list.length);
    }
    expect(labels("won")).toEqual([null]);
  });

  it("a draft never hides the call, and an offer that is out can be revised at every stage that waits for the answer", () => {
    for (const stage of ["new", "contacting", "qualified", "offer_sent", "demo_booked", "demo_done"]) expect(labels(stage, DRAFT), stage).toContain("Hívás");
    for (const stage of ["offer_sent", "demo_booked", "demo_done"]) expect(all(stage, SENT).map((m) => m.label), stage).toContain("Új ajánlat");
  });

  it("'Elfogadta' names the offer that is out, never the draft, and is missing while nothing went out", () => {
    for (const stage of ["offer_sent", "demo_done"]) {
      for (const f of [SENT, REVISED]) expect(all(stage, f).find((m) => m.kind === "accept")?.hint?.replace(/\s/g, " "), stage).toBe("AJ-1, nettó 480 000 Ft");
      expect(all(stage, DRAFT).some((m) => m.kind === "accept"), stage).toBe(false);
    }
  });

  it("writing a mail and planning a call are reachable at every open stage", () => {
    for (const stage of STAGES.filter((s) => s !== "lost")) for (const f of [{}, DRAFT, SENT, REVISED, { signed: true }, { invoiced: true }]) {
      expect(all(stage, f).map((m) => m.kind), stage).toEqual(expect.arrayContaining(["email", "schedule"]));
    }
  });

  it("without a phone number it never offers a call, and asks for the number when there is no e-mail either", () => {
    for (const stage of STAGES) expect(labels(stage, { hasPhone: false })).not.toContain("Hívás");
    expect(labels("new", { hasPhone: false })[0]).toBe("E-mail írása");
    expect(labels("new", { hasPhone: false, hasEmail: false })[0]).toBe("Telefonszám megadása");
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

describe("replacedVisit", () => {
  const NOW = 1_000, visit = { id: 5, at: 2_000 }, demo = { id: 6, at: 2_000 }, f = { visit, demo };
  it("a new time takes the place of the visit the stage waits for, and of nothing else", () => {
    expect(replacedVisit("ordered", "job", f, NOW)).toBe(visit);
    expect(replacedVisit("ordered", "single_machine_demo", f, NOW)).toBeNull();
    expect(replacedVisit("demo_booked", "single_machine_demo", f, NOW)).toBe(demo);
  });
  it("in the other stages one that is still ahead is moved, never doubled; one whose time passed may have taken place", () => {
    for (const stage of ["qualified", "offer_sent", "recall", "demo_done"]) {
      expect(replacedVisit(stage, "multi_unit_demo", f, NOW), stage).toBe(demo);
      expect(replacedVisit(stage, "single_machine_demo", f, 3_000), stage).toBeNull();
    }
    expect(replacedVisit("demo_booked", "single_machine_demo", f, 3_000)).toBe(demo);
  });
});

describe("what asks first", () => {
  const offer = { id: 1, number: "AJ-1", net: 480_000 };
  const text = (stage: string) => wonConfirm(stage, offer).replace(/\s/g, " ");
  it("closing as won names the offer, and says when it will not be accepted", () => {
    for (const stage of ["offer_sent", "demo_done", "ordered"]) expect(text(stage)).toContain("Az elfogadott ajánlat: AJ-1, nettó 480 000 Ft.");
    expect(text("contacting")).toContain("A kiküldött ajánlat (AJ-1, nettó 480 000 Ft) nem lesz elfogadva.");
    expect(wonConfirm("contacting", null)).toBe("Megnyertként lezárod a leadet? Ezt nem lehet visszavonni.");
  });
  it("an offer that is accepted already is never called not accepted", () => {
    const q = wonConfirm("recall", { ...offer, accepted: true });
    expect(q).toContain("Az elfogadott ajánlat: AJ-1");
    expect(q).not.toContain("nem lesz elfogadva");
  });
  it("what the question said is what is sent: the offer, or that there was none", () => {
    expect(acceptOnWin("offer_sent", offer)).toBe(1);
    expect(acceptOnWin("offer_sent", null)).toBeNull();
    expect(acceptOnWin("recall", offer)).toBeNull();
    expect(acceptOnWin("recall", { ...offer, accepted: true })).toBe(1);
  });
  it("leaving an order ends the job, being paid does not", () => {
    expect(["contacting", "lost", "won", "ordered"].map((to) => endsJob("ordered", to))).toEqual([true, true, false, false]);
    expect(endsJob("offer_sent", "lost")).toBe(false);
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
});

describe("bookingFor", () => {
  it("books the first visit early on, a demo once an offer is in play, and the job when ordered", () => {
    expect(bookingFor("contacting")).toMatchObject({ kind: "job", event: "call_meeting_booked" });
    expect(bookingFor("offer_sent")).toEqual({ kind: "single_machine_demo", event: "demo_booked", to: "demo_booked" });
    expect(bookingFor("ordered")).toEqual({ kind: "job" });
  });
});

describe("callbackChoices", () => {
  const days = (iso: string) => callbackChoices(new Date(iso)).map((c) => `${c.label} ${c.day} ${c.time}`);
  it("morning: today is still a choice", () => {
    expect(days("2026-11-10T08:00:00Z")).toEqual([
      "Ma 15:00 2026-11-10 15:00", "Holnap 9:00 2026-11-11 09:00", "Egy hét múlva 2026-11-17 09:00", "Egy hónap múlva 2026-12-10 09:00",
    ]);
  });
  it("Friday evening: the next choice is Monday, never a weekend", () => {
    expect(days("2026-11-13T18:00:00Z")).toEqual([
      "Hétfő 9:00 2026-11-16 09:00", "Egy hét múlva 2026-11-20 09:00", "Egy hónap múlva 2026-12-14 09:00",
    ]);
  });
});
