import { describe, it, expect } from "vitest";
import { leadListQuerySchema, leadPatchSchema, leadInteractionWireSchema, toCallOutcomeInput } from "./api";
import { callOutcomeSchema } from "./outcomes-schema";

describe("lead API schemas", () => {
  it("list query defaults + caps page_size", () => {
    const d = leadListQuerySchema.parse({});
    expect(d).toMatchObject({ page: 1, page_size: 25 });
    expect(leadListQuerySchema.safeParse({ page_size: "500" }).success).toBe(false);
    expect(leadListQuerySchema.parse({ status: "recall", assigned_to: "2", page: "3" })).toMatchObject({ status: "recall", assigned_to: 2, page: 3 });
  });
  it("patch rejects empty body + unknown outcome, allows null assignee and custom_fields", () => {
    expect(leadPatchSchema.safeParse({}).success).toBe(false);
    expect(leadPatchSchema.safeParse({ outcome: "maybe" }).success).toBe(false);
    expect(leadPatchSchema.safeParse({ assigned_to_id: null, custom_fields: { a: 1, b: null } }).success).toBe(true);
  });
  it("patch rejects lost_reason without outcome=lost (would 200 with an unchanged lead)", () => {
    expect(leadPatchSchema.safeParse({ lost_reason: "No budget" }).success).toBe(false);
    expect(leadPatchSchema.safeParse({ outcome: "won", lost_reason: "No budget" }).success).toBe(false);
    expect(leadPatchSchema.safeParse({ outcome: "lost", lost_reason: "No budget" }).success).toBe(true);
    // …and the mirror rule: lost without a why is the gap Péter flagged.
    expect(leadPatchSchema.safeParse({ outcome: "lost" }).success).toBe(false);
    expect(leadPatchSchema.safeParse({ outcome: "lost", lost_reason: "xy" }).success).toBe(false);
  });
  it("wire lost_reason reaches the shared schema, and its absence is rejected there", () => {
    const ok = leadInteractionWireSchema.parse({ outcome: "disqualified", note: "n", lost_reason: "Nincs betonszerkezetük" });
    expect(callOutcomeSchema.safeParse(toCallOutcomeInput(ok)).success).toBe(true);
    const bad = leadInteractionWireSchema.parse({ outcome: "disqualified", note: "n" });
    expect(callOutcomeSchema.safeParse(toCallOutcomeInput(bad)).success).toBe(false);
  });
  it("wire interaction payload maps to the shared modal schema (same rules)", () => {
    const wire = leadInteractionWireSchema.parse({ outcome: "callback_requested", note: "x", callback_at: "2026-09-10T10:00:00Z", assigned_to_id: "2" });
    const r = callOutcomeSchema.safeParse(toCallOutcomeInput(wire));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.assignedToId).toBe(2);
    // no note → the shared rule blocks it, exactly like the UI
    expect(callOutcomeSchema.safeParse(toCallOutcomeInput(leadInteractionWireSchema.parse({ outcome: "no_answer" }))).success).toBe(false);
  });
});

describe("updated_since in list queries", () => {
  it("leads: parsed to a Date, empty is undefined, garbage fails", () => {
    expect(leadListQuerySchema.parse({ updated_since: "2026-11-01T00:00:00Z" }).updated_since).toEqual(new Date("2026-11-01T00:00:00Z"));
    expect(leadListQuerySchema.parse({ updated_since: "" }).updated_since).toBeUndefined();
    expect(leadListQuerySchema.safeParse({ updated_since: "nope" }).success).toBe(false);
  });
});

it("a logged call can name the offer that was accepted", () => {
  expect(toCallOutcomeInput(leadInteractionWireSchema.parse({ outcome: "offer_accepted", note: "Mehet", accept_quote_id: 42 }))).toMatchObject({ acceptQuoteId: 42 });
});
