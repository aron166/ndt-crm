import { describe, expect, it } from "vitest";
import { ALL_KINDS } from "./kinds";
import { callGuide, type GuideFacts } from "./call-guide";
import { DEFAULT_QUALIFICATION_QUESTIONS } from "./qualification";
import { MACHINE_QUESTIONS } from "./machine-sales";

const facts: GuideFacts = { kind: "new", offerType: "service", source: "Weboldal", caller: "Minta Péter", spoke: false, offer: null };
const TYPES = ["service", "rental", "purchase"] as const;
const STANDS = [...ALL_KINDS.map((kind) => ({ kind })), ...(["ordered", "done", "paid"] as const).map((job) => ({ kind: "accepted" as const, job }))];
const all = STANDS.flatMap((stand) => TYPES.map((offerType) => callGuide({ ...facts, ...stand, offerType })));

describe("call guide", () => {
  it("every stage and every thing we sell has an opening, questions and a close", () => {
    for (const g of all) for (const part of [g.open, g.ask, g.objections, g.close]) expect(part.length).toBeGreaterThan(0);
  });
  it("saves only into questions that exist", () => {
    const known = new Map([...DEFAULT_QUALIFICATION_QUESTIONS, ...MACHINE_QUESTIONS].map((q) => [q.slug, q]));
    for (const q of all.flatMap((g) => g.ask)) if (q.slug) expect(known.has(q.slug), q.slug).toBe(true);
  });
  it("promises nothing Péter has not confirmed: no price, no depth, no unfilled fact", () => {
    const text = JSON.stringify(all);
    expect(text).not.toMatch(/\d+\s*(Ft|forint|cm|centi)/i);
    expect(text).not.toMatch(/garancia|röntgen|undefined|null/i);
  });
  it("opens with how they came in, or with the earlier talk", () => {
    expect(callGuide({ ...facts, source: "Corvid" }).open.join(" ")).toContain("Válaszolt a levelünkre");
    expect(callGuide({ ...facts, spoke: true }).open.join(" ")).toContain("már beszéltünk");
    expect(callGuide({ ...facts, source: "Ismeretlen" }).open.join(" ")).toContain("A megkeresése miatt");
  });
  it("names the offer that is out", () => expect(callGuide({ ...facts, kind: "offer", offer: "AJ-1" }).open[1]).toContain("AJ-1"));
});
