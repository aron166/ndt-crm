import { describe, expect, it } from "vitest";
import { buildDigest, entryTasks, maxAgeDeadline, planTransition, slaDeadline } from "@/lib/leads/lifecycle";
import { callWhenPhrase } from "@/lib/leads/intake-notify";
import { DEFAULT_RULES, rulesFromSettings, salesRulesSchema } from "./sales-rules";

const wed = (h: string) => new Date(`2026-11-11T${h}:00+01:00`);
const RULES = { ...DEFAULT_RULES, firstCallHours: 3, offerDays: 3, followUpDays: [1, 4] };

describe("the rules of a business", () => {
  it("are the ones we had until it changes them, and a broken value is left out on its own", () => {
    expect(rulesFromSettings(null)).toEqual({ firstCallHours: 1, offerDays: 1, followUpDays: [2, 5, 10], paymentDays: 8, deciderBeforeOffer: false });
    expect(rulesFromSettings({ salesRules: { offerDays: 3, paymentDays: "soon", followUpDays: [] } })).toEqual({ ...DEFAULT_RULES, offerDays: 3 });
  });

  it("keep the follow-up days in order, once each, and refuse nonsense in words", () => {
    expect(salesRulesSchema.parse({ ...DEFAULT_RULES, followUpDays: [7, 3, 3] }).followUpDays).toEqual([3, 7]);
    expect(salesRulesSchema.safeParse({ ...DEFAULT_RULES, followUpDays: [NaN] }).error?.issues[0].message).toMatch(/^Follow-up calls: one to five days/);
    expect(salesRulesSchema.safeParse({ ...DEFAULT_RULES, firstCallHours: 0 }).error?.issues[0].message).toBe("First call: a whole number from 1 to 8");
  });

  it("the first call: inside the working day, else the next working morning", () => {
    expect(slaDeadline(wed("10:00"))).toEqual(wed("11:00"));
    expect(slaDeadline(wed("10:00"), RULES)).toEqual(wed("13:00"));
    expect(slaDeadline(wed("13:30"), RULES)).toEqual(wed("16:30"));
    expect(slaDeadline(wed("14:30"), RULES)).toEqual(new Date("2026-11-12T09:30:00+01:00"));
    expect(slaDeadline(wed("06:00"), RULES)).toEqual(wed("09:30"));
  });

  it("the customer is told what we hold ourselves to", () => {
    expect(callWhenPhrase(wed("10:00"))).toBe("egy órán belül");
    expect(callWhenPhrase(wed("10:00"), RULES)).toBe("3 órán belül");
    expect(callWhenPhrase(wed("14:30"), RULES)).toBe("a következő munkanapon 9:30-ig");
  });

  it("the offer and the calls after it", () => {
    expect(entryTasks("qualified", "call_qualified", wed("10:00"), { rules: RULES })[0].dueDate).toEqual(new Date("2026-11-16T10:00:00+01:00"));
    expect(entryTasks("offer_sent", "offer_sent", wed("10:00"), { rules: RULES }).map((t) => t.title)).toEqual(["Ajánlat utánkövetés (1. nap)", "Ajánlat utánkövetés (4. nap)"]);
    const lead = { status: "qualified", assignedToId: 1, attempts: 0, nextAction: null, nextDue: null } as Parameters<typeof planTransition>[0];
    const plan = planTransition(lead, { from: "qualified", event: "offer_sent", to: "offer_sent", action: null }, { rules: RULES }, wed("10:00"));
    expect("data" in plan && plan.data.nextDue).toEqual(new Date("2026-11-12T10:00:00+01:00"));
  });

  it("too old in its stage follows the same days", () => {
    const at = (status: string) => ({ id: 1, name: "x", ownerName: null, attempts: 0, nextAction: "x", status, statusEnteredAt: wed("10:00"), nextDue: null, recallDate: null });
    expect(maxAgeDeadline(at("offer_sent"))).toEqual(new Date("2026-11-21T10:00:00+01:00"));
    expect(maxAgeDeadline(at("offer_sent"), RULES)).toEqual(new Date("2026-11-15T10:00:00+01:00"));
    expect(buildDigest([at("offer_sent")], new Date("2026-11-17T08:00:00+01:00"), RULES).pastMaxAge).toHaveLength(1);
    expect(buildDigest([at("offer_sent")], new Date("2026-11-17T08:00:00+01:00")).pastMaxAge).toHaveLength(0);
  });
});
