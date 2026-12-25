"use client";
// Step plan editor, limited to the channels the kind allows. The server re-checks the shape.

import k from "@/components/astryx/page.module.css";
import { CHANNEL_LABEL, channelsFor, type StepDraft } from "@/lib/campaigns/labels";
import type { CampaignKind } from "@/lib/campaigns/rules";
import s from "./campaigns.module.css";

export function StepsEditor({ kind, steps, onChange, assets }: { kind: CampaignKind; steps: StepDraft[]; onChange: (s: StepDraft[]) => void; assets?: { id: number; title: string }[] }) {
  const channels = channelsFor(kind);
  const set = (i: number, patch: Partial<StepDraft>) => onChange(steps.map((st, j) => (j === i ? { ...st, ...patch } : st)));
  return (
    <div>
      <ol className={s.steps}>
        {steps.map((st, i) => (
          <li key={i} className={s.step}>
            <span className={s.stepNo}>{i + 1}</span>
            <div className={s.stepEdit}>
              <select aria-label={`Step ${i + 1} channel`} className={s.input} value={st.channel} onChange={(e) => set(i, { channel: e.target.value as StepDraft["channel"] })}>
                {channels.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
              </select>
              <label className={k.muted}>
                wait{" "}
                <input aria-label={`Step ${i + 1} wait in working days`} className={s.input} style={{ width: 72 }} type="number" min={0} max={60} value={st.wait_days} onChange={(e) => set(i, { wait_days: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
                {" "}working days
              </label>
              <select aria-label={`Step ${i + 1} recipients`} className={s.input} value={st.audience_rule} onChange={(e) => set(i, { audience_rule: e.target.value as StepDraft["audience_rule"] })}>
                <option value="all">everyone</option>
                <option value="no_reply">no reply yet</option>
                <option value="no_answer">did not answer</option>
              </select>
              {assets && (
                <select aria-label={`Step ${i + 1} content`} className={s.input} value={st.content_item_id ?? ""} onChange={(e) => set(i, { content_item_id: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">no content</option>
                  {assets.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
                </select>
              )}
            </div>
            <button type="button" className={k.btn} onClick={() => onChange(steps.filter((_, j) => j !== i))} disabled={steps.length <= 1}>Delete</button>
          </li>
        ))}
      </ol>
      <button type="button" className={k.btn} style={{ marginTop: 12 }} disabled={steps.length >= 20}
        onClick={() => onChange([...steps, { channel: channels[channels.length - 1], wait_days: 3, audience_rule: "all" }])}>
        Add step
      </button>
      {kind === "sequence" && <p className={k.muted}>In a sequence the first step is the email; a call only comes after it.</p>}
    </div>
  );
}
