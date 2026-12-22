import { describe, expect, it } from "vitest";
import { bookingFor, callbackChoices, nextMoves, type MoveFacts } from "./next-move";
import { DEFAULT_TRANSITIONS } from "./lifecycle";

const facts: MoveFacts = { hasPhone: true, hasEmail: true, offer: null, visitBooked: false, signed: false, invoiced: false, onSite: true };
const labels = (stage: string, f: Partial<MoveFacts> = {}) => {
  const m = nextMoves(stage, { ...facts, ...f });
  return [m.main?.label ?? null, ...m.quiet.map((q) => q.label)];
};
const STAGES = ["new", "contacting", "discovery_booked", "qualified", "offer_sent", "demo_booked", "demo_done", "ordered", "recall", "lost"];

describe("nextMoves", () => {
  it.each<[string, Partial<MoveFacts>, string]>([
    ["new", {}, "Hívás"],
    ["contacting", {}, "Hívás"],
    ["recall", {}, "Hívás"],
    ["qualified", {}, "Ajánlat készítése"],
    ["qualified", { offer: "draft" }, "Elküldtem"],
    ["contacting", { offer: "draft" }, "Elküldtem"],
    ["qualified", { offer: "expired" }, "Ajánlat készítése"],
    ["offer_sent", { offer: "sent" }, "Hívás"],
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

  it("without a phone number it never offers a call, and asks for the number when there is no e-mail either", () => {
    for (const stage of STAGES) expect(labels(stage, { hasPhone: false })).not.toContain("Hívás");
    expect(labels("new", { hasPhone: false })[0]).toBe("E-mail írása");
    expect(labels("new", { hasPhone: false, hasEmail: false })[0]).toBe("Telefonszám megadása");
  });

  it("every event exists in the stage rules, with the right target", () => {
    for (const stage of STAGES) {
      for (const offer of [null, "draft", "sent"]) {
        const m = nextMoves(stage, { ...facts, offer });
        for (const x of [m.main!, ...m.quiet]) {
          if (x.event) expect(DEFAULT_TRANSITIONS.find((t) => t.from === stage && t.event === x.event)?.to, `${stage}/${x.event}`).toBe(x.to);
        }
      }
    }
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
