"use client";

import { useState } from "react";
import { setContentOutreachSlot } from "@/app/actions/content";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import { MAX_STEP } from "@/lib/outreach/steps";
import { useRun } from "./use-run";

/** Which touch of which campaign this email is. */
export function CampaignStep({ item, campaigns, onDone }: { item: ReviewPageData["item"]; campaigns: string[]; onDone: () => void }) {
  const { busy, error, setError, run } = useRun();
  const [campaign, setCampaign] = useState(item.outreachCampaign ?? "");
  const [step, setStep] = useState(item.outreachStep?.toString() ?? "");

  function save(e: React.FormEvent) {
    e.preventDefault();
    const key = campaign.trim(), n = parseInt(step, 10);
    if (!key || !Number.isInteger(n) || n < 1 || n > MAX_STEP) return setError(UI.outreachSlotInvalid);
    run(() => setContentOutreachSlot({ itemId: item.id, campaign: key, step: n }), onDone);
  }

  return (
    <form onSubmit={save} className={f.form}>
      <Field label={UI.outreachSlotCampaign}><input className="input-ds" list="outreach-campaigns" value={campaign} onChange={(e) => setCampaign(e.target.value)} required autoFocus /></Field>
      <datalist id="outreach-campaigns">{campaigns.map((c) => <option key={c} value={c} />)}</datalist>
      <Field label={UI.outreachSlotStep}><input className="input-ds" type="number" min={1} max={MAX_STEP} value={step} onChange={(e) => setStep(e.target.value)} required /></Field>
      {error && <p className={f.error} role="alert">{error}</p>}
      <div className={f.actions}>
        <button type="submit" className="btn primary" disabled={busy}>{UI.outreachSlotSave}</button>
        {item.outreachCampaign != null && <button type="button" className="btn" disabled={busy} onClick={() => run(() => setContentOutreachSlot({ itemId: item.id, campaign: null, step: null }), onDone)}>{UI.outreachSlotClear}</button>}
        <button type="button" className="btn" disabled={busy} onClick={onDone}>{UI.cancel}</button>
      </div>
    </form>
  );
}
