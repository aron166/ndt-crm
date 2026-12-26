"use client";

import { useState } from "react";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { ACTION_LABEL, CAMPAIGN_TRIGGER_LABEL, OUTBOUND, OUTCOME_LABEL, REPLY_LABEL, SAFE } from "./rule-labels";

/** A new rule of a campaign: when, on which outcome, then what. */
export function RuleForm({ campaignId, outbound, leadStatuses, users, busy, onSave, onCancel }: {
  campaignId: number; outbound: boolean; leadStatuses: { key: string; label: string }[]; users: { id: number; name: string }[];
  busy: boolean; onSave: (form: FormData) => void; onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("campaign_member_replied");
  const [outcome, setOutcome] = useState("");
  const [action, setAction] = useState("create_task");
  const [text, setText] = useState("");
  const [subject, setSubject] = useState("");
  const [status, setStatus] = useState("");
  const [user, setUser] = useState("");
  const actions = outbound ? [...SAFE, ...OUTBOUND] : SAFE;

  function config(): Record<string, unknown> {
    if (action === "create_task") return { titleTemplate: text, type: "call", dueInDays: 1 };
    if (action === "add_note") return { textTemplate: text };
    if (action === "change_lead_status") return { toStatus: status };
    if (action === "assign_lead") return { assignedToId: Number(user) };
    if (action === "webhook_out") return { url: text };
    return { subjectTemplate: subject, bodyTemplate: text, sendOnce: true };
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const form = new FormData();
    form.set("name", name);
    form.set("triggerType", trigger);
    form.set("actionType", action);
    form.set("triggerConfig", JSON.stringify({ campaignId, ...((trigger === "campaign_call_outcome" || trigger === "campaign_member_replied") && outcome ? { outcome } : {}) }));
    form.set("actionConfig", JSON.stringify(config()));
    onSave(form);
  }

  const pick = (label: string, value: string, set: (v: string) => void, options: [string, string][], first?: string) => (
    <Field label={label}>
      <select className="input-ds" value={value} onChange={(e) => set(e.target.value)} required={first === "Pick one"}>
        {first && <option value="">{first}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </Field>
  );
  return (
    <form onSubmit={submit} className={f.form} aria-label="New campaign rule">
      <div className={f.grid}>
        <Field label="Name" wide><input className="input-ds" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="off" /></Field>
        {pick("When", trigger, (v) => { setTrigger(v); setOutcome(""); }, Object.entries(CAMPAIGN_TRIGGER_LABEL))}
        {trigger === "campaign_member_replied" && pick("Reply", outcome, setOutcome, Object.entries(REPLY_LABEL), "Any")}
        {trigger === "campaign_call_outcome" && pick("Outcome", outcome, setOutcome, Object.entries(OUTCOME_LABEL), "Any")}
        {pick("Then", action, setAction, actions.map((a) => [a, ACTION_LABEL[a]]))}
        {action === "change_lead_status" ? pick("Target stage", status, setStatus, leadStatuses.filter((x) => x.key !== "won").map((x) => [x.key, x.label]), "Pick one")
          : action === "assign_lead" ? pick("Owner", user, setUser, users.map((u) => [String(u.id), u.name]), "Pick one")
          : action === "send_email" ? (
            <>
              <Field label="Email subject" wide><input className="input-ds" value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={200} /></Field>
              <Field label="Email body" wide><textarea className="input-ds" rows={6} value={text} onChange={(e) => setText(e.target.value)} required maxLength={5000} /></Field>
            </>
          ) : (
            <Field label={action === "create_task" ? "Task title" : action === "add_note" ? "Note" : "https webhook URL"} hint={action === "webhook_out" ? undefined : "{company} becomes the company's name"} wide>
              <input className="input-ds" value={text} onChange={(e) => setText(e.target.value)} required maxLength={2000} />
            </Field>
          )}
      </div>
      <div className={f.actions}>
        <button type="submit" className="btn primary" disabled={busy}>Save</button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
