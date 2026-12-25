"use client";

import { writeCallNote } from "@/lib/leads/call-note";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { logLeadCall } from "@/app/actions/leads";
import { queueCallTranscript } from "@/app/actions/calls";
import { AUTO_OUTCOME_LABELS } from "@/lib/calls/auto-outcome";
import { END_JOB_CONFIRM } from "@/lib/leads/next-move";
import { callEndsJob, outcomesFor, CALL_OUTCOMES, CALL_OUTCOMES_NEEDING_DETAIL, isLostCallOutcome, LOST_REASON_MAX, TECHNOLOGY_WORD_MAX, type CallOutcomeKey } from "@/lib/leads/outcomes";
import { TIER_LABEL, isTier } from "@/lib/leads/tier";
import type { DriveLead } from "@/lib/leads/drive";
import type { ScriptVariant } from "@/lib/leads/scripts";
import Link from "next/link";
// Hungarian copy is PROPOSAL until Áron approves.
import { displayScriptLabel, displayScriptText, isPlaceholderText } from "@/lib/leads/placeholder";
import type { BookingConflictInfo } from "@/lib/leads/service";
import k from "@/components/astryx/page.module.css";
import m from "./drive.module.css";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

// /drive — one column, thumb-reachable, phone-at-arm's-length in a car.
// Outcome rules (which extra field, min lengths) live server-side in
// lib/leads/outcomes.ts; this screen only reveals the right field and relays
// whatever error the server sends back.

const NEEDS_FIELD = new Set<CallOutcomeKey>(CALL_OUTCOMES_NEEDING_DETAIL);
const OUTCOME_TONE: Partial<Record<CallOutcomeKey, "red" | "green">> = {
  not_interested: "red",
  disqualified: "red",
  meeting_booked: "green",
};

function outcomeBtnStyle(tone: "red" | "green" | undefined): React.CSSProperties {
  return {
    width: "100%", minHeight: 56, padding: "10px 16px",
    fontSize: 16, fontWeight: 600, borderRadius: 10,
    border: "1px solid " + (tone === "red" ? "var(--ui-danger)" : tone === "green" ? "var(--ui-success)" : "var(--ui-border-strong)"),
    background: tone === "red" ? "var(--ui-danger-surface)" : tone === "green" ? "var(--ui-success-surface)" : "var(--ui-surface)",
    color: tone === "red" ? "var(--ui-danger-text)" : tone === "green" ? "var(--ui-success-text)" : "var(--ui-text)",
    cursor: "pointer",
  };
}

export function DriveScreen({ initialQueue, scriptVariants = [] }: { initialQueue: DriveLead[]; scriptVariants?: ScriptVariant[] }) {
  const router = useRouter();
  const [queue, setQueue] = useState(initialQueue);
  // Which lead ids are done (skipped or saved) this session — an index would
  // get scrambled every time a fresh queue reshuffles a `no_answer` lead back
  // toward the top, replaying the same lead forever and undoing every skip.
  const [done, setDone] = useState<Set<number>>(new Set());
  const [note, setNote] = useState("");
  const [selectedOutcome, setSelectedOutcome] = useState<CallOutcomeKey | null>(null);
  const [callbackAt, setCallbackAt] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<BookingConflictInfo[] | null>(null);
  const [queuedMessage, setQueuedMessage] = useState<string | null>(null);
  const [pending, startTransition] = useBusy();
  const submitting = useRef(false);
  const [scriptKey, setScriptKey] = useState("");
  const [technologyWord, setTechnologyWord] = useState("");
  const [scriptOpen, setScriptOpen] = useState(false);

  // A fresh queue arrives (router.refresh() re-runs the server component and
  // hands us a new array) — keep it, but never reset `done`: that's what was
  // undoing every skip and re-serving `no_answer` leads on loop.
  useEffect(() => {
    setQueue(initialQueue);
  }, [initialQueue]);

  const lead = queue.find((l) => !done.has(l.id));
  // Count what is actually left in THIS queue — `done` can hold ids a refresh
  // has already dropped from it.
  const remaining = queue.filter((l) => !done.has(l.id)).length;
  // Same A/B default rule as the kanban's CallOutcomeModal: deterministic on
  // the lead id, not random — a re-render must not switch the script mid-call.
  const defaultScriptKey = lead ? scriptVariants[lead.id % scriptVariants.length]?.key ?? "" : "";
  // Recompute for the NEW lead once the queue advances — resetFields() runs
  // before this re-render sees the new `lead`, so it can't pick the right
  // default itself. Adjusting state during render (React's documented pattern
  // for this) instead of an effect: correct on the SAME render as the new
  // lead, no extra commit.
  // queuedMessage is NOT reset here: it confirms the PREVIOUS lead's dictation
  // saved, and this block fires the moment the queue advances to the next
  // lead — clearing it here would null it out before it ever paints. It is
  // cleared only by an explicit next action (resetFields, called from skip /
  // submit / queueTranscript).
  const [trackedLeadId, setTrackedLeadId] = useState(lead?.id);
  if (lead?.id !== trackedLeadId) {
    setTrackedLeadId(lead?.id);
    setScriptKey(defaultScriptKey);
  }
  const script = scriptVariants.find((v) => v.key === scriptKey) ?? null;

  function resetFields() {
    setNote(""); setSelectedOutcome(null); setCallbackAt("");
    setLostReason(""); setExpanded(false); setError(null);
    setQueuedMessage(null); setTechnologyWord("");
    // scriptKey is NOT reset here: `lead` still points at the OLD lead in this
    // closure, so defaultScriptKey would be the old lead's default. The
    // useEffect above recomputes it once the new `lead` is rendered.
    setScriptOpen(false);
  }

  function skip() {
    if (!lead) return;
    resetFields();
    setDone((d) => new Set(d).add(lead.id));
  }

  function submit(outcome: CallOutcomeKey) {
    if (!lead || submitting.current) return;
    if (callEndsJob(lead.stage, outcome) && !confirm(END_JOB_CONFIRM)) return;
    submitting.current = true;
    setError(null);
    setConflictNotice(null);
    startTransition(async () => {
      try {
        const res = await logLeadCall(lead.id, {
          outcome,
          note,
          callbackAt: outcome === "callback_requested" && callbackAt ? new Date(callbackAt).toISOString() : null,
          // Booking happens only in the lead page drawer.
          demoWith: null, bookingAt: null, bookingKind: null,
          lostReason: isLostCallOutcome(outcome) ? lostReason : null,
          scriptVariant: scriptKey || undefined,
          technologyWord: technologyWord.trim() || undefined,
        });
        if ("error" in res) { setError(res.error); return; }
        writeCallNote(lead.id, ""); // a note left on the lead page is spent
        if (res.bookingConflicts?.length > 0) setConflictNotice(res.bookingConflicts);
        resetFields();
        setDone((d) => new Set(d).add(lead.id));
      } catch {
        setError("Could not save: try again");
      } finally {
        submitting.current = false;
      }
    });
  }

  // Dictate-and-save: the note IS the transcript. Stores it as a fact (no
  // outcome applied here — see queueCallTranscript) and advances the queue
  // exactly like a submitted outcome, same double-tap guard.
  function queueTranscript() {
    if (!lead || submitting.current || note.trim() === "") return;
    submitting.current = true;
    setError(null);
    setConflictNotice(null);
    startTransition(async () => {
      try {
        const res = await queueCallTranscript(lead.id, note);
        if ("error" in res) { setError(res.error); return; }
        resetFields();
        setQueuedMessage(AUTO_OUTCOME_LABELS.analyzeQueued);
        setDone((d) => new Set(d).add(lead.id));
      } catch {
        setError("Could not save: try again");
      } finally {
        submitting.current = false;
      }
    });
  }

  function tapOutcome(key: CallOutcomeKey) {
    setError(null);
    // Every outcome needs a non-empty note server-side (callOutcomeSchema) —
    // no_answer/wrong_number have no other field, so without a note typed
    // already they must still stop at the confirm step instead of submitting
    // an outcome that is guaranteed to fail.
    if (NEEDS_FIELD.has(key) || note.trim() === "") {
      setSelectedOutcome(key);
    } else {
      submit(key);
    }
  }

  // Rendered on the lead card AND on the empty-queue screen: the last call of a
  // drive can be the one that collides.
  const notice = conflictNotice && (
        <div style={{ background: "var(--ui-warning-surface)", color: "var(--ui-warning-text)", fontSize: 14, padding: "8px 10px", borderRadius: 6 }}>
          <p style={{ margin: "0 0 6px", fontWeight: 600 }}>Saved, but it clashes in the calendar:</p>
          {conflictNotice.map((c) => (
            <p key={c.taskId} style={{ margin: 0 }}>
              {c.title} ({new Date(c.startsAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}):{" "}
              {c.movable === "existing"
                ? "the existing booking has lower priority, that one can be moved."
                : "this new booking has lower priority, this one can be moved."}
            </p>
          ))}
          <button onClick={() => setConflictNotice(null)} className={k.btn} style={{ marginTop: 6, border: "1px solid var(--ui-warning)", color: "var(--ui-warning-text)", fontSize: 14 }}>
            OK
          </button>
        </div>
      );

  if (!lead) {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", padding: 24, minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, textAlign: "center", background: "var(--ui-page)", color: "var(--ui-text)" }}>
        {notice}
        <p style={{ fontSize: 16, color: "var(--ui-text)" }}>No more leads in the queue.</p>
        <button style={outcomeBtnStyle(undefined)} onClick={() => router.refresh()}>Refresh</button>
      </div>
    );
  }

  const contextLines = [
    ...lead.apropo,
    lead.serviceInterest,
    lead.message,
  ].filter((v): v is string => !!v && v.trim().length > 0);

  const tierLabel = lead.tier && isTier(lead.tier) ? TIER_LABEL[lead.tier] : lead.tier;

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "16px 16px 32px", minHeight: "100dvh", display: "flex", flexDirection: "column", gap: 16, background: "var(--ui-page)", color: "var(--ui-text)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 14, color: "var(--ui-text-muted)" }}>
        <span>{remaining} / {queue.length}</span>
        <button onClick={skip} disabled={pending} className={k.btn}>
          Skip
        </button>
      </div>

      {notice}

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--ui-text)", margin: 0, lineHeight: 1.25 }}>{lead.companyName}</h1>
        {lead.personName && <div style={{ fontSize: 16, color: "var(--ui-text)", marginTop: 2 }}>{lead.personName}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, alignItems: "center" }}>
          {lead.city && <span style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>{lead.city}</span>}
          {lead.tier && (
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--ui-text)", border: "1px solid var(--ui-border-strong)", borderRadius: 999, padding: "2px 8px" }}>
              {tierLabel}
            </span>
          )}
          {lead.callbackAt && (
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--ui-warning-text)", background: "var(--ui-warning-surface)", borderRadius: 999, padding: "2px 8px" }}>
              Call back due
            </span>
          )}
        </div>
      </div>

      {lead.phone ? (
        <a
          href={`tel:${lead.phone.replace(/\s+/g, "")}`}
          className={`${k.btn} ${k.btnPrimary}`}
          style={{
            display: "block", width: "100%", textAlign: "center", boxSizing: "border-box",
            padding: "18px 16px", fontSize: 22, fontWeight: 700, borderRadius: 12,
            textDecoration: "none",
          }}
        >
          {lead.phone}
        </a>
      ) : (
        <div style={{ width: "100%", boxSizing: "border-box", textAlign: "center", padding: "18px 16px", fontSize: 18, fontWeight: 600, borderRadius: 12, background: "var(--ui-surface)", color: "var(--ui-text-muted)", border: "1px solid var(--ui-border)" }}>
          No phone number
        </div>
      )}

      {(contextLines.length > 0 || lead.lastNote) && (
        <div className={m.panel} style={{ fontSize: 14, color: "var(--ui-text)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, ...(expanded ? {} : { maxHeight: 88, overflow: "hidden" }) }}>
            {contextLines.map((line, i) => <p key={i} style={{ margin: 0, lineHeight: 1.5 }}>{line}</p>)}
            {lead.lastNote && (
              <div>
                <div style={{ fontSize: 14, color: "var(--ui-text-muted)", marginBottom: 2 }}>Last note</div>
                <p style={{ margin: 0, lineHeight: 1.5 }}>{en(lead.lastNote)}</p>
              </div>
            )}
          </div>
          {(contextLines.length > 0 || lead.lastNote) && (
            <button onClick={() => setExpanded((e) => !e)} className={m.link}>
              {expanded ? "less" : "more"}
            </button>
          )}
        </div>
      )}

      {scriptVariants.length > 0 && (
        <div className={m.panel}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <select className={`${m.field} ${m.grow}`} value={scriptKey} onChange={(e) => setScriptKey(e.target.value)}>
              <option value="">No script</option>
              {scriptVariants.map((v) => <option key={v.key} value={v.key}>{displayScriptLabel(v.label)}</option>)}
            </select>
            {script && (script.body || script.liveMissing) && (
              <button onClick={() => setScriptOpen((o) => !o)} className={m.link}>
                {scriptOpen ? "Hide script" : "Show script"}
              </button>
            )}
          </div>
          {scriptOpen && script && (script.body || script.liveMissing) && (
            <p style={{ margin: "8px 0 0", fontSize: 14, color: "var(--ui-text)", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
              {script.liveMissing ? "No live version: the script is still waiting for approval." : displayScriptText(script.body)}
              {!script.liveMissing && isPlaceholderText(script.body) && (
                <> <Link href="/leads/setup" className={k.link}>Set up</Link></>
              )}
            </p>
          )}
        </div>
      )}

      <div>
        <div style={{ fontSize: 14, color: "var(--ui-text-muted)", marginBottom: 4 }}>Customer’s word for the technology</div>
        <input
          className={m.field}
          value={technologyWord}
          onChange={(e) => setTechnologyWord(e.target.value)}
          maxLength={TECHNOLOGY_WORD_MAX}
          placeholder="e.g. material testing"
        />
        <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--ui-text-muted)" }}>
          What the customer said, word for word. Optional.
        </p>
      </div>

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note"
        rows={3}
        className={`${m.field} ${m.textarea}`}
        style={{ fontFamily: "inherit" }}
      />

      {error && <p style={{ margin: 0, fontSize: 14, color: "var(--ui-danger-text)" }}>{error}</p>}
      {queuedMessage && <p style={{ margin: 0, fontSize: 14, color: "var(--ui-success-text)" }}>{queuedMessage}</p>}

      {/* Once an outcome needs a detail, the other five buttons go away: in a
          car the screen must hold one decision at a time, not seven. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {(selectedOutcome ? CALL_OUTCOMES.filter((o) => o.key === selectedOutcome) : outcomesFor(null)).map((o) => (
          <button key={o.key} disabled={pending} onClick={() => tapOutcome(o.key)} className={k.btn} style={outcomeBtnStyle(OUTCOME_TONE[o.key])}>
            {en(o.label)}
          </button>
        ))}
      </div>

      {/* Dictate-and-save: an additional path, not a replacement for the six
          outcome buttons above — the outcome itself gets parsed out-of-band. */}
      {!selectedOutcome && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <button
            disabled={pending || note.trim() === ""}
            onClick={queueTranscript}
            className={k.btn}
            style={outcomeBtnStyle(undefined)}
          >
            {AUTO_OUTCOME_LABELS.analyze}
          </button>
          <p style={{ margin: 0, fontSize: 14, color: "var(--ui-text-muted)", textAlign: "center" }}>
            {AUTO_OUTCOME_LABELS.analyzeHint}
          </p>
        </div>
      )}

      {selectedOutcome && (NEEDS_FIELD.has(selectedOutcome) || note.trim() === "") && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {note.trim() === "" && (
            <p style={{ margin: 0, fontSize: 14, color: "var(--ui-danger-text)" }}>The note is required</p>
          )}
          {selectedOutcome === "callback_requested" && (
            <input type="datetime-local" className={m.field} value={callbackAt} onChange={(e) => setCallbackAt(e.target.value)} />
          )}
          {selectedOutcome === "meeting_booked" && (
            // PROPOSAL copy
            <Link
              href={`/leads/${lead.id}?mode=call&book=1&from=drive`}
              className={`${k.btn} ${k.btnPrimary}`}
              style={{ width: "100%", textDecoration: "none", justifyContent: "center" }}
              onClick={() => { if (note.trim()) writeCallNote(lead.id, note.trim()); }}
            >Book a time on the lead page</Link>
          )}
          {(selectedOutcome === "not_interested" || selectedOutcome === "disqualified") && (
            <input
              className={m.field}
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              maxLength={LOST_REASON_MAX}
              placeholder="Why was it lost? (required)"
            />
          )}
          {selectedOutcome !== "meeting_booked" && (
            <button disabled={pending || note.trim() === ""} onClick={() => submit(selectedOutcome)} className={k.btn} style={outcomeBtnStyle("green")}>
              {pending ? "Saving…" : "Save"}
            </button>
          )}
          <button
            disabled={pending}
            onClick={() => { setSelectedOutcome(null); setError(null); }}
            className={k.btn}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
