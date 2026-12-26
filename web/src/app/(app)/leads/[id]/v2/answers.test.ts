import { describe, expect, it } from "vitest";
import type { QualificationQuestion } from "@/lib/leads/qualification";
import { answerRows, setterAnswersFrom } from "./answers";

const q = (slug: string, label: string) => ({ slug, label, type: "text" }) as unknown as QualificationQuestion;
const at = "2026-12-01T08:00:00Z";
const questions = [q("size", "Size"), q("when", "When"), q("site", "Site")];

describe("what we know of an opportunity", () => {
  it("one row per question in their order, the call outranks the form and the form is still told", () => {
    const rows = answerRows(questions, { when: { form: { value: "January", at } }, size: { form: { value: "100", at }, setter: { value: "180", at } } }, {});
    expect(rows).toEqual([
      { slug: "size", question: "Size", value: "180", note: "On the form: 100" },
      { slug: "when", question: "When", value: "January" },
    ]);
  });
  it("keeps an answer to a deleted question and one from before sources were recorded", () => {
    const rows = answerRows(questions, { gone: { form: { value: "x", at } } }, { site: "Győr" });
    expect(rows.map((r) => [r.question, r.value, r.note])).toEqual([["Site", "Győr", "Source unknown"], ["gone (question deleted)", "x", undefined]]);
  });
  it("the form opens on the setter's own answers to questions still asked", () => {
    expect(setterAnswersFrom({ size: { form: { value: "100", at } }, when: { setter: { value: "May", at } }, gone: { setter: { value: "x", at } } }, questions)).toEqual({ when: "May" });
  });
});
