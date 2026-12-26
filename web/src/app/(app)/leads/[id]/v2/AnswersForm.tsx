"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveLeadQualification } from "@/app/actions/leads";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { en } from "@/lib/en";
import { ANSWER_MAX, phoneWording, type AnswerSources, type QualificationQuestion } from "@/lib/leads/qualification";
import { useBusy } from "@/lib/use-busy";
import { setterAnswersFrom } from "./answers";
import { InPage } from "@/components/customer/InPage";
import f from "@/components/customer/form.module.css";

/** The answers from the call, editable. Never filled in from the form: what the form said stands under the field. */
export function AnswersForm({ leadId, questions, sources, section, onDone }: {
  leadId: number;
  questions: QualificationQuestion[];
  sources: AnswerSources;
  /** A heading above the question with this slug (the machine-sale questions). */
  section?: { slug: string; label: string };
  onDone: () => void;
}) {
  const router = useRouter();
  const [first] = useState(() => setterAnswersFrom(sources, questions));
  const [draft, setDraft] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const dirty = JSON.stringify(draft) !== JSON.stringify(first);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) { onDone(); return; }
    setError(null);
    start(async () => {
      try {
        const res = await saveLeadQualification(leadId, draft);
        if ("error" in res) { setError(res.error); return; }
        onDone();
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  }

  return (
    <InPage label="What we know" busy={pending} onClose={onDone}>
      <form className={f.form} onSubmit={save}>
        {questions.map((q) => {
          const said = sources[q.slug]?.form;
          const field = { maxLength: ANSWER_MAX, value: draft[q.slug] ?? "", onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [q.slug]: e.target.value })) };
          // A one-line answer gets a one-line field; number, postcode and anything longer keep the room.
          const oneLine = q.type === "choice" || q.type === "text" || q.type === "contact";
          const notes = [q.required && "Required", q.draft && "The wording is a draft", said && `On the form: ${said.value}`].filter(Boolean).join(". ");
          return (
            <div key={q.slug} className={f.group}>
              {section?.slug === q.slug && <h3 className={f.h}>{en(section.label)}</h3>}
              <label className={f.field}>
                {phoneWording(q)}
                {oneLine ? <Input {...field} list={q.type === "choice" ? `q-${q.slug}-options` : undefined} /> : <Textarea rows={2} {...field} />}
              </label>
              {q.type === "choice" && q.options && <datalist id={`q-${q.slug}-options`}>{q.options.map((o) => <option key={o} value={o} />)}</datalist>}
              {notes && <p className={f.hint}>{notes}</p>}
            </div>
          );
        })}
        {error && <p className={f.error} role="alert">{error}</p>}
        <div className={f.end}>
          <button type="submit" className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
          <button type="button" className="btn" data-close disabled={pending} onClick={onDone}>Cancel</button>
        </div>
      </form>
    </InPage>
  );
}
