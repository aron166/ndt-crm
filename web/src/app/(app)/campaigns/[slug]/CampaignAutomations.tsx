"use client";
// Campaign > Automations (item 5): the automation rules scoped to THIS campaign, on the existing
// engine (trigger_config.campaignId). Safe internal actions by default; send_email and webhook_out
// only while the campaign's outbound switch is on (Áron's, part of the approval hash). Seeds nothing.

import { useState } from "react";
import { useRouter } from "next/navigation";
import k from "@/components/astryx/page.module.css";
import { createAutomation, deleteAutomation, toggleAutomation } from "@/app/actions/automations";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import s from "../campaigns.module.css";

export interface CampaignRule {
  id: number; name: string; isActive: boolean; triggerType: string; actionType: string;
  triggerConfig: Record<string, unknown> | null; actionConfig: Record<string, unknown>; lastRunAt: string | null;
}

export const CAMPAIGN_TRIGGER_LABEL: Record<string, string> = {
  campaign_member_replied: "A member replied",
  campaign_member_promoted: "A member became a lead",
  campaign_call_outcome: "A call outcome was logged",
  campaign_step_completed: "An email step was sent",
};
const REPLY_LABEL: Record<string, string> = { reply_positive: "Positive reply", reply_negative: "Negative reply" };
const OUTCOME_LABEL: Record<string, string> = {
  no_answer: "No answer", interested: "Interested", wants: "Wants it", not_interested: "Not interested", bad_number: "Bad number",
};
const ACTION_LABEL: Record<string, string> = {
  create_task: "Create task", change_lead_status: "Move lead stage", assign_lead: "Set lead owner", add_note: "Note on the company",
  send_email: "Send email (outbound)", webhook_out: "Webhook (outbound)",
};
const SAFE = ["create_task", "change_lead_status", "assign_lead", "add_note"];
const OUTBOUND = OUTBOUND_ACTION_TYPES;

function describe(r: CampaignRule): string {
  const o = typeof r.triggerConfig?.outcome === "string" ? r.triggerConfig.outcome : null;
  const out = o ? `: ${OUTCOME_LABEL[o] ?? REPLY_LABEL[o] ?? o}` : "";
  return `${CAMPAIGN_TRIGGER_LABEL[r.triggerType] ?? r.triggerType}${out} → ${ACTION_LABEL[r.actionType] ?? r.actionType}`;
}

export function CampaignAutomations({ campaignId, rules, outbound, leadStatuses, users }: {
  campaignId: number; rules: CampaignRule[]; outbound: boolean;
  leadStatuses: { key: string; label: string }[]; users: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("campaign_member_replied");
  const [outcome, setOutcome] = useState("");
  const [action, setAction] = useState("create_task");
  const [text, setText] = useState("");
  const [subject, setSubject] = useState("");
  const [status, setStatus] = useState("");
  const [user, setUser] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const actions = outbound ? [...SAFE, ...OUTBOUND] : SAFE;

  async function run(fn: () => Promise<{ success?: boolean; error?: string }>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      if (r.error) setMsg({ ok: false, text: r.error });
      else { setMsg({ ok: true, text: done }); router.refresh(); }
      return !r.error;
    } catch {
      setMsg({ ok: false, text: "Network error, try again" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  function config(): Record<string, unknown> {
    if (action === "create_task") return { titleTemplate: text, type: "call", dueInDays: 1 };
    if (action === "add_note") return { textTemplate: text };
    if (action === "change_lead_status") return { toStatus: status };
    if (action === "assign_lead") return { assignedToId: Number(user) };
    if (action === "webhook_out") return { url: text };
    return { subjectTemplate: subject, bodyTemplate: text, sendOnce: true };
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const f = new FormData();
    f.set("name", name);
    f.set("triggerType", trigger);
    f.set("actionType", action);
    f.set("triggerConfig", JSON.stringify({ campaignId, ...((trigger === "campaign_call_outcome" || trigger === "campaign_member_replied") && outcome ? { outcome } : {}) }));
    f.set("actionConfig", JSON.stringify(config()));
    if (await run(() => createAutomation(f), "Rule saved")) { setOpen(false); setName(""); setText(""); }
  }

  return (
    <section className={k.section} aria-label="Automations">
      <div className={k.groupHead}>
        <h2 className={k.groupTitle}>Automations</h2>
        {!open && <button type="button" className={k.btn} onClick={() => setOpen(true)}>New rule</button>}
      </div>
      <p className={k.muted}>
        These run only on this campaign&apos;s events. Internal actions: task, lead stage, owner, note.
        {outbound ? " Outbound automations are on (Áron): email and webhook can be picked." : " Outbound actions (email, webhook) only when Áron turns on the campaign's outbound automations."}
        {" "}There is no Telegram notice action yet. There is no opened event: we do not track opens.
      </p>
      {rules.length === 0 ? (
        <p className={k.muted}>No rules for this campaign.</p>
      ) : (
        <ul className={s.ruleList}>
          {rules.map((r) => {
            const inert = OUTBOUND.includes(r.actionType) && !outbound;
            return (
              <li key={r.id} className={k.kv}>
                <span>
                  <span className={k.strong}>{r.name}</span>
                  <span className={k.muted}> {describe(r)}{inert ? " (not running: outbound automations are off)" : ""}{r.lastRunAt ? `, last run ${r.lastRunAt.slice(0, 10)}` : ""}</span>
                </span>
                <span className={k.actions}>
                  <button type="button" className={k.btn} disabled={busy} onClick={() => run(() => toggleAutomation(r.id, !r.isActive), r.isActive ? "Turned off" : "Turned on")}>{r.isActive ? "Turn off" : "Turn on"}</button>
                  <button type="button" className={k.btn} disabled={busy} onClick={() => { if (confirm("Delete this rule?")) run(() => deleteAutomation(r.id), "Deleted"); }}>Delete</button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <form onSubmit={create} className={s.ruleForm} aria-label="New campaign rule">
          <label className={s.field}><span>Name</span><input className={s.input} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} /></label>
          <label className={s.field}><span>When</span>
            <select className={s.input} value={trigger} onChange={(e) => { setTrigger(e.target.value); setOutcome(""); }}>
              {Object.entries(CAMPAIGN_TRIGGER_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          {(trigger === "campaign_call_outcome" || trigger === "campaign_member_replied") && (
            <label className={s.field}><span>{trigger === "campaign_member_replied" ? "Reply" : "Outcome"}</span>
              <select className={s.input} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                <option value="">Any</option>
                {Object.entries(trigger === "campaign_member_replied" ? REPLY_LABEL : OUTCOME_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          )}
          <label className={s.field}><span>Then</span>
            <select className={s.input} value={action} onChange={(e) => setAction(e.target.value)}>
              {actions.map((a) => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
            </select>
          </label>
          {action === "change_lead_status" ? (
            <label className={s.field}><span>Target stage</span>
              <select className={s.input} value={status} onChange={(e) => setStatus(e.target.value)} required>
                <option value="">Pick one</option>
                {leadStatuses.filter((x) => x.key !== "won").map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
            </label>
          ) : action === "assign_lead" ? (
            <label className={s.field}><span>Owner</span>
              <select className={s.input} value={user} onChange={(e) => setUser(e.target.value)} required>
                <option value="">Pick one</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
          ) : action === "send_email" ? (
            <>
              <label className={s.field}><span>Email subject</span><input className={s.input} value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={200} /></label>
              <label className={s.field}><span>Email body</span><textarea className={s.input} rows={6} value={text} onChange={(e) => setText(e.target.value)} required maxLength={5000} /></label>
            </>
          ) : (
            <label className={s.field}>
              <span>{action === "create_task" ? "Task title ({company} can be used)" : action === "add_note" ? "Note ({company} can be used)" : "https webhook URL"}</span>
              <input className={s.input} value={text} onChange={(e) => setText(e.target.value)} required maxLength={2000} />
            </label>
          )}
          <div className={k.actions}>
            <button type="submit" className={`${k.btn} ${k.btnPrimary}`} disabled={busy}>Save</button>
            <button type="button" className={k.btn} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
      {msg && <p className={msg.ok ? s.ok : s.err} role="status">{msg.text}</p>}
    </section>
  );
}
