import { describe, it, expect } from "vitest";
import { validateInteractionInput } from "@/lib/interactions";

describe("validateInteractionInput", () => {
  const valid = {
    type: "call",
    notes: "Érdeklődő, visszahív hétfőn.",
    occurredAt: "2026-05-12T10:00",
  };

  it("returns null for valid input", () => {
    expect(validateInteractionInput(valid)).toBeNull();
  });

  it("requires type", () => {
    expect(validateInteractionInput({ ...valid, type: "" })).toBe("Type is required");
    expect(validateInteractionInput({ ...valid, type: undefined })).toBe("Type is required");
  });

  it("requires notes", () => {
    expect(validateInteractionInput({ ...valid, notes: "" })).toBe("Note is required");
    expect(validateInteractionInput({ ...valid, notes: "   " })).toBe("Note is required");
  });

  it("requires occurredAt", () => {
    expect(validateInteractionInput({ ...valid, occurredAt: "" })).toBe("Date is required");
    expect(validateInteractionInput({ ...valid, occurredAt: undefined })).toBe("Date is required");
  });

  it("accepts optional direction and outcome", () => {
    expect(
      validateInteractionInput({ ...valid, direction: "inbound", outcome: "interested" })
    ).toBeNull();
  });
});
