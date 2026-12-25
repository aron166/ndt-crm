"use client";

import { SettingsFields } from "@/components/access/Access";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, ArrowDown, Plus, Trash2, AlertTriangle } from "lucide-react";
import { saveQualificationQuestions } from "@/app/actions/leads";
import { en } from "@/lib/en";
import k from "@/components/astryx/page.module.css";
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
import { useBusy } from "@/lib/use-busy";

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
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy();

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
  }

  function addQuestion() {
    setItems((prev) => [...prev, emptyQuestion(activeSet)]);
  }

  function removeQuestion(i: number) {
    setItems((prev) => prev.filter((_, idx) => idx !== i));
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
    <section className={k.section}>
      <h2 className={k.h2}>Setter questions</h2>
      <div className={m.tabs} role="tablist">
        {sets.map((st) => (
          <button
            key={st.key}
            type="button"
            role="tab"
            aria-selected={activeSet === st.key}
            onClick={() => setActiveSet(st.key)}
            className={`${m.tab} ${activeSet === st.key ? m.tabOn : ""}`}
          >
            {en(st.label)}
          </button>
        ))}
      </div>

      <SettingsFields>
      <div className={m.list}>
        {visible.map(({ q, i }, pos) => {
          const noSets = (q.sets ?? []).length === 0;
          return (
            <div key={i} className={k.card}>
              <div className={m.rowHead}>
                <div className={k.muted}>
                  id: <code>{q.slug || "(new, set on save)"}</code> (statistics key, never changes)
                </div>
                <div className={m.iconRow}>
                  <button type="button" aria-label="Move up" onClick={() => moveInSet(i, -1)} disabled={pos === 0} className={`${k.btn} ${k.btnIcon}`}>
                    <ArrowUp style={{ width: 13, height: 13 }} />
                  </button>
                  <button type="button" aria-label="Move down" onClick={() => moveInSet(i, 1)} disabled={pos === visible.length - 1} className={`${k.btn} ${k.btnIcon}`}>
                    <ArrowDown style={{ width: 13, height: 13 }} />
                  </button>
                  <button type="button" aria-label="Delete question" onClick={() => removeQuestion(i)} className={`${k.btn} ${k.btnIcon} ${m.danger}`}>
                    <Trash2 style={{ width: 13, height: 13 }} />
                  </button>
                </div>
              </div>

              <div>
                <label className={m.label}>Question (form)</label>
                <input className={m.field} value={q.label} maxLength={LABEL_MAX} onChange={(e) => patch(i, { label: e.target.value })} />
              </div>
              <div>
                <label className={m.label}>Question (phone); if empty, the form text is read out</label>
                <input className={m.field} value={q.phoneLabel ?? ""} maxLength={LABEL_MAX} onChange={(e) => patch(i, { phoneLabel: e.target.value || undefined })} />
              </div>

              <div className={m.fieldRow}>
                <div>
                  <label className={m.label}>Answer type</label>
                  <select
                    value={q.type ?? "text"}
                    onChange={(e) => patch(i, { type: e.target.value === "text" ? undefined : (e.target.value as QualificationQuestion["type"]) })}
                    className={m.field}
                  >
                    {ANSWER_TYPES.map((t) => (
                      <option key={t} value={t}>{TYPE_LABELS[t] ?? t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={m.label}>Branch</label>
                  <select
                    value={q.branch ?? ""}
                    onChange={(e) => patch(i, { branch: (e.target.value || undefined) as QualificationQuestion["branch"] })}
                    className={m.field}
                  >
                    <option value="">both</option>
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>{BRANCH_LABELS[b] ?? b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={m.label}>Audience</label>
                  <select
                    value={q.audience ?? ""}
                    onChange={(e) => patch(i, { audience: (e.target.value || undefined) as QualificationQuestion["audience"] })}
                    className={m.field}
                  >
                    <option value="">both</option>
                    {AUDIENCES.map((a) => (
                      <option key={a} value={a}>{AUDIENCE_LABELS[a] ?? a}</option>
                    ))}
                  </select>
                </div>
              </div>

              {q.type === "choice" && (
                <div>
                  <label className={m.label}>Options (one per line)</label>
                  <textarea
                    rows={3}
                    value={(q.options ?? []).join("\n")}
                    onChange={(e) => patch(i, { options: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })}
                    className={`${m.field} ${m.textarea} font-mono-ndt`}
                  />
                </div>
              )}

              <div className={m.checks}>
                {/* Not choice-only: a free-text question is exactly where the
                    "other" answers are meant to accumulate (raw46 D11). */}
                <label className={m.check}>
                  <input type="checkbox" checked={q.allowOther ?? false} onChange={(e) => patch(i, { allowOther: e.target.checked })} />
                  Allow free text for other
                </label>
                <label className={m.check}>
                  <input type="checkbox" checked={q.required ?? false} onChange={(e) => patch(i, { required: e.target.checked })} />
                  Required
                </label>
              </div>

              <div>
                <label className={m.label}>Question sets</label>
                <div className={m.checks}>
                  {sets.map((st) => (
                    <label key={st.key} className={m.check}>
                      <input
                        type="checkbox"
                        checked={(q.sets ?? []).includes(st.key)}
                        onChange={(e) => toggleSet(i, st.key, e.target.checked)}
                      />
                      {en(st.label)}
                    </label>
                  ))}
                </div>
                {noSets && (
                  // Not "it will never be asked": questionsFromSettings puts a
                  // set-less question back into the discovery set, so the
                  // warning has to say what actually happens. Retiring a
                  // question is the delete button. (Vanda, #113.)
                  <p className={m.warn}>
                    <AlertTriangle size={12} aria-hidden="true" /> Not in any set: on save it goes into the discovery questions. To remove it for good, delete it.
                  </p>
                )}
              </div>
            </div>
          );
        })}

        <div>
          <button
            type="button"
            className={k.btn}
            onClick={addQuestion}
          >
            <Plus style={{ width: 14, height: 14 }} /> Add question
          </button>
        </div>
      </div>

      <div>
        <label className={m.label}>Product leaflet link</label>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://…"
          className={`${m.field} font-mono-ndt`}
        />
        <p className={`${k.muted} ${m.hint}`}>
          The lead gets this link when the landing form asks for the leaflet
          (send_intro). While it is empty, the mail shows a placeholder.
        </p>
      </div>

      {error && <p className={m.error}>{error}</p>}
      <div>
        <button type="button" className={`${k.btn} ${k.btnPrimary}`} onClick={handleSave} disabled={isPending}>
          {isPending ? "Saving…" : "Save"}
        </button>
      </div>
      </SettingsFields>
    </section>
  );
}
