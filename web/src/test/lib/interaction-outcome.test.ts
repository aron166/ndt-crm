import { expect, it } from "vitest";
import { interactionOutcomeLabel } from "@/lib/interactions";

it("a key the app wrote reads as words, a typed result stays as typed", () => {
  expect(interactionOutcomeLabel("no_answer")).toBe("No answer");
  expect(interactionOutcomeLabel("Kér ajánlatot")).toBe("Kér ajánlatot");
  expect(interactionOutcomeLabel("wants")).toBe("wants");
  expect(interactionOutcomeLabel(null)).toBe("");
});
