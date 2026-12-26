"use client";
// Creation and specification: the type is chosen at creation and fixes the step shape
// (lib/campaigns/rules stepsFitKind).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/frame/Field";
import { FormEnd } from "@/components/frame/FormEnd";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { CREATE_KINDS, defaultSteps, isContentOnly } from "@/lib/campaigns/labels";
import type { CampaignKind } from "@/lib/campaigns/rules";
import { createCampaignAction } from "@/app/actions/campaign-hub";
import { StepsEditor } from "../StepsEditor";

export function CreateCampaignForm({ users }: { users: { id: number; name: string }[] }) {
  const router = useRouter();
  // The launch list default is the sequence (Áron 2026-11-11, e-mail first for everyone).
  const [kind, setKind] = useState<CampaignKind>("sequence");
  const [name, setName] = useState("");
  const [offer, setOffer] = useState("");
  const [audience, setAudience] = useState("");
  const [owner, setOwner] = useState<number | "">("");
  const [steps, setSteps] = useState(defaultSteps("sequence"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(next: CampaignKind) {
    setKind(next);
    setSteps(defaultSteps(next));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    let r: Awaited<ReturnType<typeof createCampaignAction>>;
    try {
      r = await createCampaignAction({
      name, kind,
      ...(owner !== "" ? { owner_user_id: owner } : {}),
      brief: { ...(offer.trim() ? { offer: offer.trim() } : {}), ...(audience.trim() ? { audience: audience.trim() } : {}) },
      steps,
      });
    } catch {
      return setError("Network error, try again");
    } finally {
      setBusy(false);
    }
    if ("error" in r) return setError(r.error);
    router.push(`/campaigns/${r.slug}`);
  }

  return (
    <form onSubmit={submit}>
      <Section title="Type">
        <div role="radiogroup" aria-label="Type">
          {CREATE_KINDS.map((o) => (
            <label key={o.kind} className={f.check}>
              <input type="radio" name="kind" value={o.kind} checked={kind === o.kind} onChange={() => pick(o.kind)} />
              <span>{o.label}<small>{o.hint}</small></span>
            </label>
          ))}
        </div>
      </Section>
      <Section title="Brief">
        <div className={f.form}>
          <Field label="Name"><input className="input-ds" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="off" /></Field>
          <Field label="Goal and offer"><textarea className="input-ds" value={offer} onChange={(e) => setOffer(e.target.value)} maxLength={2000} /></Field>
          <Field label="Audience"><textarea className="input-ds" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={2000} /></Field>
          <Field label="Owner">
            <select className="input-ds" value={owner} onChange={(e) => setOwner(e.target.value ? Number(e.target.value) : "")}>
              <option value="">{isContentOnly(kind) ? "Not set" : "Not set (Péter calls)"}</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
        </div>
      </Section>
      <Section title="Steps">
        {isContentOnly(kind)
          ? <p className={f.hint}>This type is content only: items on the Marketing page and numbers entered by hand. No members, no launch.</p>
          : <StepsEditor kind={kind} steps={steps} onChange={setSteps} />}
        <div className={f.form}>
          <FormEnd result={error ? { error } : null} pending={busy} disabled={!name.trim()} label="Save draft"><span className={f.muted}>Nothing is sent until Áron launches it.</span></FormEnd>
        </div>
      </Section>
    </form>
  );
}
