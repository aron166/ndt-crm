"use client";
// Campaign > Automations (item 5): the automation rules scoped to THIS campaign, on the existing
// engine (trigger_config.campaignId). Safe internal actions by default; send_email and webhook_out
// only while the campaign's outbound switch is on (Áron's, part of the approval hash). Seeds nothing.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { createAutomation, deleteAutomation, toggleAutomation } from "@/app/actions/automations";
import { Said, type SaidMessage } from "../Said";
import s from "../campaigns.module.css";
import { RuleForm } from "./RuleForm";
import { ACTION_LABEL, CAMPAIGN_TRIGGER_LABEL, OUTBOUND, OUTCOME_LABEL, REPLY_LABEL } from "./rule-labels";

export interface CampaignRule {
  id: number; name: string; isActive: boolean; triggerType: string; actionType: string;
  triggerConfig: Record<string, unknown> | null; actionConfig: Record<string, unknown>; lastRunAt: string | null;
}

function describe(r: CampaignRule): string {
  const o = typeof r.triggerConfig?.outcome === "string" ? r.triggerConfig.outcome : null;
  const out = o ? `: ${OUTCOME_LABEL[o] ?? REPLY_LABEL[o] ?? o}` : "";
  return `${CAMPAIGN_TRIGGER_LABEL[r.triggerType] ?? r.triggerType}${out}, then ${(ACTION_LABEL[r.actionType] ?? r.actionType).toLowerCase()}`;
}

export function CampaignAutomations({ campaignId, rules, outbound, leadStatuses, users }: {
  campaignId: number; rules: CampaignRule[]; outbound: boolean;
  leadStatuses: { key: string; label: string }[]; users: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<SaidMessage>(null);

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

  const save = async (form: FormData) => { if (await run(() => createAutomation(form), "Rule saved")) setOpen(false); };

  return (
    <Section title="Automations" count={rules.length || undefined} action={!open && <button type="button" className="btn-text" onClick={() => setOpen(true)}>New rule</button>}>
      <p className={f.hint}>
        They run only on what happens in this campaign.{outbound ? " Email and webhook can be picked: outbound automations are on." : " Email and webhook need the campaign's outbound automations, which only Áron turns on."}
      </p>
      {open && <RuleForm campaignId={campaignId} outbound={outbound} leadStatuses={leadStatuses} users={users} busy={busy} onSave={save} onCancel={() => setOpen(false)} />}
      {rules.length > 0 && (
        <ul className={f.lines}>
          {rules.map((r) => {
            const inert = OUTBOUND.includes(r.actionType) && !outbound;
            return (
              <li key={r.id} className={f.line}>
                <span><span className={f.strong}>{r.name}</span> <span className={f.muted}>{describe(r)}{inert ? " (not running: outbound automations are off)" : ""}{r.lastRunAt ? `, last run ${r.lastRunAt.slice(0, 10)}` : ""}</span></span>
                <span className={f.actions}>
                  <button type="button" className="btn-text" disabled={busy} onClick={() => run(() => toggleAutomation(r.id, !r.isActive), r.isActive ? "Turned off" : "Turned on")}>{r.isActive ? "Turn off" : "Turn on"}</button>
                  <button type="button" className="btn-text" disabled={busy} onClick={() => { if (confirm("Delete this rule?")) run(() => deleteAutomation(r.id), "Deleted"); }}>Delete</button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {rules.length === 0 && !open && <p className={`${f.hint} ${s.after}`}>No rules for this campaign.</p>}
      <Said msg={msg} />
    </Section>
  );
}
