import { en } from "@/lib/en";
import { legacyAnswers, type AnswerSources, type QualificationQuestion } from "@/lib/leads/qualification";

export interface AnswerRow {
  slug: string;
  question: string;
  value: string;
  /** What else is known about the answer: where it came from, what it outranks. */
  note?: string;
}

/** PURE: every answer we have, one row per question. What was heard on a call counts, what the form said is told beside it. */
export function answerRows(questions: QualificationQuestion[], sources: AnswerSources, qualification: Record<string, string>): AnswerRow[] {
  const known = new Map(questions.map((q) => [q.slug, q]));
  const order = (slug: string) => { const i = questions.findIndex((q) => q.slug === slug); return i < 0 ? questions.length : i; };
  const row = (slug: string, value: string, note?: string): AnswerRow => {
    const q = known.get(slug);
    return { slug, question: q ? en(q.label) : `${slug} (question deleted)`, value, ...(note ? { note } : {}) };
  };
  return [
    ...Object.entries(sources).flatMap(([slug, { form, setter }]) => {
      const now = setter?.value ?? form?.value;
      if (!now) return [];
      return [row(slug, now, setter && form && setter.value !== form.value ? `On the form: ${form.value}` : undefined)];
    }),
    ...Object.entries(legacyAnswers(sources, qualification)).map(([slug, value]) => row(slug, value, "Source unknown")),
  ].sort((a, b) => order(a.slug) - order(b.slug));
}

/** The setter's own answers, one per slug: never the form's, and only for questions still asked. An answer to a deleted
 *  question would make the whole form unsavable ("Unknown question"). */
export function setterAnswersFrom(sources: AnswerSources, questions: QualificationQuestion[]): Record<string, string> {
  return Object.fromEntries(questions.flatMap((q) => { const v = sources[q.slug]?.setter?.value; return v ? [[q.slug, v]] : []; }));
}
