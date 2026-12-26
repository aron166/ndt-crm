"use client";

import { SettingsFields } from "@/components/access/Access";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, ArrowDown, Plus, Trash2 } from "lucide-react";
import { saveQualificationQuestions } from "@/app/actions/leads";
import { en } from "@/lib/en";
import { Section } from "@/components/frame/Section";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import m from "./setup.module.css";
import {
  ANSWER_TYPES,
  BRANCHES,
  AUDIENCES,
  LABEL_MAX,
  questionsInSet,
  type QualificationQuestion,
  type QuestionSet,
} from "@/lib/leads/qualification";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

const TYPE_LABELS: Record<string, string> = {
  choice: "choice",
  text: "text",
  number: "number",
  postcode: "postcode",
  contact: "contact (name, phone)",
};
const BRANCH_LABELS: Record<string, string> = { task: "only for a concrete job", curious: "only for the curious" };
const AUDIENCE_LABELS: Record<string, string> = { company: "companies only", private: "private people only" };

function emptyQuestion(setKey: string): QualificationQuestion {
  return { slug: "", label: "", sets: [setKey] };
}

export function QualificationQuestionsClient({
  questions,
  sets,
  introUrl,
}: {
  questions: QualificationQuestion[];
  sets: QuestionSet[];
  introUrl: string | null;
}) {
  const router = useRouter();
  const [items, setItems] = useState(questions);
  const [activeSet, setActiveSet] = useState(sets[0]?.key ?? "");
  const [url, setUrl] = useState(introUrl ?? "");
  /** The one question whose form is open. */
  const [openAt, setOpenAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function patch(i: number, p: Partial<QualificationQuestion>) {
    setItems((prev) => prev.map((q, idx) => (idx === i ? { ...q, ...p } : q)));
  }

  function toggleSet(i: number, key: string, on: boolean) {
    setItems((prev) =>
      prev.map((q, idx) => {
        if (idx !== i) return q;
        const cur = q.sets ?? [];
        return { ...q, sets: on ? [...cur, key] : cur.filter((sk) => sk !== key) };
      }),
    );
  }

  function moveInSet(i: number, direction: -1 | 1) {
    const visibleIdx = items.map((q, idx) => idx).filter((idx) => (items[idx].sets ?? []).includes(activeSet));
    const pos = visibleIdx.indexOf(i);
    const swapWith = visibleIdx[pos + direction];
    if (swapWith === undefined) return;
    setItems((prev) => {
      const next = [...prev];
      [next[i], next[swapWith]] = [next[swapWith], next[i]];
      return next;
    });
    setOpenAt((at) => (at === i ? swapWith : at === swapWith ? i : at));
  }

  function addQuestion() {
    setItems((prev) => [...prev, emptyQuestion(activeSet)]);
    setOpenAt(items.length);
  }

  function removeQuestion(i: number) {
    setItems((prev) => prev.filter((_, idx) => idx !== i));
    setOpenAt((at) => (at == null || at === i ? null : at > i ? at - 1 : at));
  }

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const res = await saveQualificationQuestions(items, sets, url);
      if ("error" in res) { setError(res.error); return; }
      router.refresh();
    });
  }

  const visible = questionsInSet(items, activeSet).map((q) => ({ q, i: items.indexOf(q) }));

  return (
    <Section title="Setter questions" count={visible.length || "none in this set"}>
      <div className={m.tabs} role="tablist" aria-label="Question sets">
        {sets.map((st) => (
          <button key={st.key} type="button" role="tab" aria-selected={activeSet === st.key} onClick={() => { setActiveSet(st.key); setOpenAt(null); }} className={m.tab}>{en(st.label)}</button>
        ))}
      </div>

      <SettingsFields>
      {visible.map(({ q, i }, pos) => (
        <div key={i} className={m.item}>
          <details open={openAt === i} className={m.fold}>
            <summary onClick={(e) => { e.preventDefault(); setOpenAt(openAt === i ? null : i); }}>
              <span className={m.itemName}>{q.label || "New question"}</span>
              <span className={m.words}>{[TYPE_LABELS[q.type ?? "text"] ?? q.type, q.required && "required"].filter(Boolean).join(", ")}</span>
            </summary>
            {openAt === i && <div className={m.form}>
              <FormField label="On the form"><input className="input-ds" value={q.label} maxLength={LABEL_MAX} onChange={(e) => patch(i, { label: e.target.value })} /></FormField>
              <FormField label="On the phone (empty: as on the form)">
                <input className="input-ds" value={q.phoneLabel ?? ""} maxLength={LABEL_MAX} onChange={(e) => patch(i, { phoneLabel: e.target.value || undefined })} />
              </FormField>
              <div className={m.fields}>
                <FormField label="Answer">
                  <select className="input-ds" value={q.type ?? "text"} onChange={(e) => patch(i, { type: e.target.value === "text" ? undefined : (e.target.value as QualificationQuestion["type"]) })}>
                    {ANSWER_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>)}
                  </select>
                </FormField>
                <FormField label="Branch">
                  <select className="input-ds" value={q.branch ?? ""} onChange={(e) => patch(i, { branch: (e.target.value || undefined) as QualificationQuestion["branch"] })}>
                    <option value="">both</option>
                    {BRANCHES.map((b) => <option key={b} value={b}>{BRANCH_LABELS[b] ?? b}</option>)}
                  </select>
                </FormField>
                <FormField label="Audience">
                  <select className="input-ds" value={q.audience ?? ""} onChange={(e) => patch(i, { audience: (e.target.value || undefined) as QualificationQuestion["audience"] })}>
                    <option value="">both</option>
                    {AUDIENCES.map((a) => <option key={a} value={a}>{AUDIENCE_LABELS[a] ?? a}</option>)}
                  </select>
                </FormField>
              </div>
              {q.type === "choice" && (
                <FormField label="Options, one per line">
                  <textarea rows={4} className="input-ds" value={(q.options ?? []).join("\n")} onChange={(e) => patch(i, { options: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} />
                </FormField>
              )}
              <div className={m.checks}>
                {/* Not choice-only: a free-text question is exactly where the
                    "other" answers are meant to accumulate (raw46 D11). */}
                <label className={m.check}><input type="checkbox" checked={q.allowOther ?? false} onChange={(e) => patch(i, { allowOther: e.target.checked })} />Allow free text for other</label>
                <label className={m.check}><input type="checkbox" checked={q.required ?? false} onChange={(e) => patch(i, { required: e.target.checked })} />Required</label>
              </div>
              <div className="field-group" role="group" aria-label="Question sets">
                <span className="field-label">Asked in</span>
                <div className={m.checks}>
                  {sets.map((st) => (
                    <label key={st.key} className={m.check}><input type="checkbox" checked={(q.sets ?? []).includes(st.key)} onChange={(e) => toggleSet(i, st.key, e.target.checked)} />{en(st.label)}</label>
                  ))}
                </div>
                {/* Not "it will never be asked": questionsFromSettings puts a set-less question back into the discovery set. */}
                {(q.sets ?? []).length === 0 && <p className={m.warn}>In no set: on save it goes into the discovery questions. To remove it for good, delete it.</p>}
              </div>
              <p className={m.hint}>Its key in the numbers: {q.slug ? <code>{q.slug}</code> : "set on save"}. It never changes.</p>
            </div>}
          </details>
          <span className={`${m.acts} ${m.quiet}`}>
            <button type="button" aria-label="Move up" title="Move up" onClick={() => moveInSet(i, -1)} disabled={pos === 0} className="btn sm icon ghost"><ArrowUp aria-hidden /></button>
            <button type="button" aria-label="Move down" title="Move down" onClick={() => moveInSet(i, 1)} disabled={pos === visible.length - 1} className="btn sm icon ghost"><ArrowDown aria-hidden /></button>
            <button type="button" aria-label="Delete question" title="Delete" onClick={() => removeQuestion(i)} className="btn sm icon ghost"><Trash2 aria-hidden /></button>
          </span>
        </div>
      ))}
      <button type="button" className={`btn sm ${m.add}`} onClick={addQuestion}><Plus aria-hidden />Add question</button>

      <div className={m.foot}>
        <FormField label="Product leaflet link" hint="Sent when the landing form asks for the leaflet. While it is empty, the mail shows a placeholder.">
          <input className="input-ds" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </FormField>
        <FormError>{error}</FormError>
        <div className={m.actions}><button type="button" className="btn primary" onClick={handleSave} disabled={isPending}>{isPending ? "Saving…" : "Save questions"}</button></div>
      </div>
      </SettingsFields>
    </Section>
  );
}
