"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveLeadQualification } from "@/app/actions/leads";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  ANSWER_MAX,
  SET_DISCOVERY,
  phoneWording,
  legacyAnswers,
  questionsInSet,
  type AnswerSources,
  type QualificationQuestion,
  type QuestionSet,
} from "@/lib/leads/qualification";
import { MACHINE_SET } from "@/lib/leads/machine-sales";
import { formatDateTime } from "@/lib/utils";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

/**
 * The setter's own answers, one per slug — never the form's, and only for
 * questions the tenant still asks.
 *
 * Seeding from every slug in `answer_sources` meant a question deleted at
 * /leads/setup kept feeding its old answer into the draft, and `parseAnswers`
 * rejects an unknown slug: the whole block became unsavable with "Unknown
 * question" until the question was put back. (Vanda, #113.)
 */
function setterAnswersFrom(
  sources: AnswerSources,
  questions: QualificationQuestion[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of questions) {
    const v = sources[q.slug]?.setter?.value;
    if (v) out[q.slug] = v;
  }
  return out;
}

function DraftChip() {
  return (
    <span
      className="badge-ds"
      style={{ marginLeft: 6, color: "var(--ui-text-muted)", borderColor: "var(--ui-border)", fontWeight: 500 }}
      title="The question wording is still a draft, Áron finalises it"
    >
draft
    </span>
  );
}

/** Block 1 — read-only: what the form/lead itself said, with its provenance. */
function FormAnswersBlock({
  questions,
  sources,
  qualification,
  campaign,
  receivedDate,
  sets,
}: {
  questions: QualificationQuestion[];
  sources: AnswerSources;
  qualification: Record<string, string>;
  campaign: string | null;
  receivedDate: string | Date | null;
  sets: QuestionSet[];
}) {
  const bySlug = new Map(questions.map((q) => [q.slug, q]));
  const formEntries = Object.entries(sources).filter(([, rec]) => rec.form);
  const legacy = legacyAnswers(sources, qualification);
  const legacyEntries = Object.entries(legacy);

  // The set is a property of the form submission, not of one question — any
  // form answer's `set` names it, they all share one (per the intake design).
  const anyForm = formEntries.find(([, rec]) => rec.form)?.[1]?.form;
  const setKey = anyForm?.set ?? null;
  const when = receivedDate ?? anyForm?.at ?? null;

  const headerParts = [
    campaign ? `campaign: ${campaign}` : null,
    // The stored value is the set KEY; show the tenant's name for it, falling
    // back to the key when the set has since been renamed away.
    setKey ? `question set: ${en(sets.find((x) => x.key === setKey)?.label ?? setKey)}` : null,
    when ? formatDateTime(when) : null,
  ].filter(Boolean);

  return (
    <div className="panel">
      <div className="panel-head"><div className="panel-title">Their answers on the form</div></div>
      <div className="panel-pad space-y-3">
        {headerParts.length > 0 && formEntries.length > 0 && (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>{headerParts.join(" · ")}</div>
        )}

        {formEntries.length === 0 && legacyEntries.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>No form answers.</div>
        ) : (
          <>
            {formEntries.map(([slug, rec]) => {
              const q = bySlug.get(slug);
              return (
                <div key={slug} className="flex justify-between" style={{ fontSize: 13, gap: 10 }}>
                  <span style={{ color: q ? "var(--ui-text-muted)" : "var(--ui-text-disabled)" }}>
                    {q ? en(q.label) : slug}
                    {!q && <span style={{ fontStyle: "italic" }}> (question deleted)</span>}
                  </span>
                  <span style={{ color: "var(--ui-text)", textAlign: "right" }}>{rec.form!.value}</span>
                </div>
              );
            })}

            {legacyEntries.length > 0 && (
              <div style={{ paddingTop: 8, marginTop: 4, borderTop: "1px solid var(--ui-border)" }}>
                <div style={{ fontSize: 11, color: "var(--ui-text-muted)", marginBottom: 6 }}>
source unknown (from before recording)
                </div>
                <div className="space-y-2">
                  {legacyEntries.map(([slug, value]) => {
                    const q = bySlug.get(slug);
                    return (
                      <div key={slug} className="flex justify-between" style={{ fontSize: 13, gap: 10 }}>
                        <span style={{ color: "var(--ui-text-muted)" }}>{q ? en(q.label) : slug}</span>
                        <span style={{ color: "var(--ui-text-muted)", textAlign: "right" }}>{value}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Block 2 — today's panel: the setter's own answers, editable, never pre-filled from the form. */
function CallAnswersBlock({
  leadId,
  questions,
  sources,
  section,
}: {
  leadId: number;
  questions: QualificationQuestion[];
  sources: AnswerSources;
  /** A heading shown above the question with this slug (the machine-sale questions). */
  section?: { slug: string; label: string };
}) {
  const router = useRouter();
  const answers = setterAnswersFrom(sources, questions);
  const [draft, setDraft] = useState<Record<string, string>>(answers);
  const [prevAnswers, setPrevAnswers] = useState(answers);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useBusy();

  // Render-phase sync when the server sends fresh answers (same idiom as
  // LeadStatusSetupClient) — never a useEffect that fights the user's typing.
  if (JSON.stringify(prevAnswers) !== JSON.stringify(answers)) {
    setPrevAnswers(answers);
    setDraft(answers);
  }

  if (questions.length === 0) return null;

  const dirty = JSON.stringify(draft) !== JSON.stringify(answers);

  function handleChange(slug: string, value: string) {
    setDraft((d) => ({ ...d, [slug]: value }));
    setSaved(false);
  }

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const res = await saveLeadQualification(leadId, draft);
      if ("error" in res) { setError(res.error); return; }
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div className="panel">
      <div className="panel-head"><div className="panel-title">What we know from the call</div></div>
      <div className="panel-pad space-y-3">
        {questions.map((q) => {
          const rec = sources[q.slug];
          // A one-line answer gets a one-line field; number/postcode and
          // anything longer keep the textarea the setter has today.
          const oneLine = q.type === "choice" || q.type === "text" || q.type === "contact";
          return (
            <div key={q.slug}>
              {section?.slug === q.slug && (
                <div className="panel-title" style={{ borderTop: "1px solid var(--ui-border)", paddingTop: 12, marginBottom: 8 }}>
{en(section.label)}
                </div>
              )}
              <label className="field-label">
                {phoneWording(q)}
                {q.required && (
                  <span style={{ marginLeft: 6, fontSize: 11, color: "var(--ui-danger-text)" }}>required</span>
                )}
                {q.draft && <DraftChip />}
              </label>
              {oneLine ? (
                <Input
                  maxLength={ANSWER_MAX}
                  value={draft[q.slug] ?? ""}
                  onChange={(e) => handleChange(q.slug, e.target.value)}
                  list={q.type === "choice" ? `q-${q.slug}-options` : undefined}
                />
              ) : (
                <Textarea
                  rows={2}
                  maxLength={ANSWER_MAX}
                  value={draft[q.slug] ?? ""}
                  onChange={(e) => handleChange(q.slug, e.target.value)}
                />
              )}
              {q.type === "choice" && q.options && q.options.length > 0 && (
                <>
                  <datalist id={`q-${q.slug}-options`}>
                    {q.options.map((o) => <option key={o} value={o} />)}
                  </datalist>
                  <div style={{ fontSize: 11, color: "var(--ui-text-muted)", marginTop: 2 }}>
                    {q.options.join(" · ")}
                  </div>
                </>
              )}
              {rec?.form && (
                <div style={{ fontSize: 11, color: "var(--ui-text-muted)", marginTop: 2 }}>
                  On the form: “{rec.form.value}” · {formatDateTime(rec.form.at)}
                </div>
              )}
              {rec?.setter && rec?.form && (
                // Only where there is a form answer to outrank — on a slug the
                // form never answered, "this one counts" says nothing.
                <div style={{ fontSize: 11, color: "var(--ui-success-text)", marginTop: 2 }}>this one counts</div>
              )}
            </div>
          );
        })}
        {error && <p style={{ fontSize: 12, color: "var(--ui-danger-text)" }}>{error}</p>}
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={handleSave} disabled={isPending || !dirty}>
            {isPending ? "Saving…" : "Save"}
          </Button>
          {saved && !dirty && <span style={{ fontSize: 12, color: "var(--ui-success-text)" }}>Saved</span>}
        </div>
      </div>
    </div>
  );
}

export function LeadQualificationPanel({
  leadId,
  questions,
  answerSources,
  qualification,
  campaign,
  receivedDate,
  sets,
  machineSale = false,
}: {
  leadId: number;
  questions: QualificationQuestion[];
  answerSources: AnswerSources;
  qualification: Record<string, string>;
  campaign: string | null;
  receivedDate: string | Date | null;
  sets: QuestionSet[];
  /** offer_type or intent says purchase/rental: ask the machine-sale questions too. */
  machineSale?: boolean;
}) {
  const discovery = questionsInSet(questions, SET_DISCOVERY);
  const machine = questionsInSet(questions, MACHINE_SET).filter((q) => !discovery.includes(q));
  // Shown for a machine-sale lead, and for any lead that already has one of these answers.
  const showMachine = machine.length > 0 && (machineSale || machine.some((q) => answerSources[q.slug] || qualification[q.slug]));
  return (
    <div className="space-y-4">
      <FormAnswersBlock
        questions={questions}
        sources={answerSources}
        qualification={qualification}
        campaign={campaign}
        receivedDate={receivedDate}
        sets={sets}
      />
      {/* The setter asks the DISCOVERY set. Short-form-only questions are not
          the setter's to ask again — `reach` ("hol érünk el") is wording for the
          form, and its answer is the contact columns, not a stored answer. */}
      <CallAnswersBlock
        leadId={leadId}
        questions={showMachine ? [...discovery, ...machine] : discovery}
        sources={answerSources}
        section={showMachine ? { slug: machine[0].slug, label: sets.find((x) => x.key === MACHINE_SET)?.label ?? MACHINE_SET } : undefined}
      />
    </div>
  );
}
