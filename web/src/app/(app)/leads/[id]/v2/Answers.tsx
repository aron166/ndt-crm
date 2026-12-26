"use client";

import { useState } from "react";
import { Section } from "@/components/frame/Section";
import { en } from "@/lib/en";
import { MACHINE_SET } from "@/lib/leads/machine-sales";
import { questionsInSet, SET_DISCOVERY, type AnswerSources, type QualificationQuestion, type QuestionSet } from "@/lib/leads/qualification";
import { AnswersForm } from "./AnswersForm";
import { answerRows } from "./answers";
import s from "./answers.module.css";

/** What the form said and what we heard since. The questions of a call can be filled in here too. */
export function Answers({ leadId, questions, answerSources, qualification, sets, machineSale }: {
  leadId: number;
  questions: QualificationQuestion[];
  answerSources: AnswerSources;
  qualification: Record<string, string>;
  sets: QuestionSet[];
  /** offer_type or intent says purchase/rental: ask the machine-sale questions too. */
  machineSale: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const rows = answerRows(questions, answerSources, qualification);
  // The DISCOVERY set is what a call asks. A question only the short form has ("where do we reach you") is not asked again.
  const discovery = questionsInSet(questions, SET_DISCOVERY);
  const machine = questionsInSet(questions, MACHINE_SET).filter((q) => !discovery.includes(q));
  // Shown for a machine-sale lead, and for any lead that already has one of these answers.
  const showMachine = machine.length > 0 && (machineSale || machine.some((q) => answerSources[q.slug] || qualification[q.slug]));
  const asked = showMachine ? [...discovery, ...machine] : discovery;
  const setKey = Object.values(answerSources).find((x) => x.form)?.form?.set;
  const form = setKey && `form: ${en(sets.find((x) => x.key === setKey)?.label ?? setKey)}`;
  if (rows.length === 0 && asked.length === 0) return null;
  return (
    <Section title="What we know" count={editing ? null : rows.length === 0 ? "nothing yet" : form}
      action={!editing && asked.length > 0 && <button type="button" className="btn-text" onClick={() => setEditing(true)}>{rows.length === 0 ? "Fill in" : "Change"}</button>}>
      {editing ? (
        <AnswersForm leadId={leadId} questions={asked} sources={answerSources} onDone={() => setEditing(false)}
          section={showMachine ? { slug: machine[0].slug, label: sets.find((x) => x.key === MACHINE_SET)?.label ?? MACHINE_SET } : undefined} />
      ) : rows.length > 0 && (
        <dl className={s.rows}>
          {rows.map((r) => <div key={r.slug}><dt>{r.question}</dt><dd>{r.value}{r.note && <span>{r.note}</span>}</dd></div>)}
        </dl>
      )}
    </Section>
  );
}
