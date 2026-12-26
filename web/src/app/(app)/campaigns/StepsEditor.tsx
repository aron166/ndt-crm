"use client";
// Step plan editor, limited to the channels the kind allows. The server re-checks the shape.

import { Plus, X } from "lucide-react";
import f from "@/components/frame/form.module.css";
import { CHANNEL_LABEL, channelsFor, type StepDraft } from "@/lib/campaigns/labels";
import type { CampaignKind } from "@/lib/campaigns/rules";
import s from "./campaigns.module.css";

export function StepsEditor({ kind, steps, onChange }: { kind: CampaignKind; steps: StepDraft[]; onChange: (s: StepDraft[]) => void }) {
  const channels = channelsFor(kind);
  const set = (i: number, patch: Partial<StepDraft>) => onChange(steps.map((st, j) => (j === i ? { ...st, ...patch } : st)));
  return (
    <div>
      <ol className={s.steps}>
        {steps.map((st, i) => (
          <li key={i} className={s.step}>
            <span className={s.no}>{i + 1}</span>
            <div className={s.edit}>
              <select aria-label={`Step ${i + 1} channel`} className="input-ds" value={st.channel} onChange={(e) => set(i, { channel: e.target.value as StepDraft["channel"] })}>
                {channels.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
              </select>
              <label>
                wait
                <input aria-label={`Step ${i + 1} wait in working days`} className="input-ds" type="number" min={0} max={60} value={st.wait_days} onChange={(e) => set(i, { wait_days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
                working days
              </label>
              <select aria-label={`Step ${i + 1} recipients`} className="input-ds" value={st.audience_rule} onChange={(e) => set(i, { audience_rule: e.target.value as StepDraft["audience_rule"] })}>
                <option value="all">everyone</option>
                <option value="no_reply">no reply yet</option>
                <option value="no_answer">did not answer</option>
              </select>
            </div>
            <button type="button" className="btn ghost icon" aria-label={`Delete step ${i + 1}`} onClick={() => onChange(steps.filter((_, j) => j !== i))} disabled={steps.length <= 1}><X aria-hidden /></button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn-text" disabled={steps.length >= 20} onClick={() => onChange([...steps, { channel: channels[channels.length - 1], wait_days: 3, audience_rule: "all" }])}><Plus size={16} aria-hidden /> Step</button>
      {kind === "sequence" && <p className={`${f.hint} ${s.after}`}>In a sequence the first step is the email; a call only comes after it.</p>}
    </div>
  );
}
