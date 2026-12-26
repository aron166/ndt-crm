"use client";
// The campaign's steps with each step's asset state; editable by a person. Saving the steps of a
// running or paused campaign sends it back to draft (a new approval), and the page says so.

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { assetStateLabel, channelsFor, foldRows, stepLine, unfoldSteps, type SeqRow, type StepDraft } from "@/lib/campaigns/labels";
import type { CampaignKind } from "@/lib/campaigns/rules";
import type { AssetState } from "@/lib/campaigns/hub";
import { saveStepsAction } from "@/app/actions/campaign-hub";
import { SequenceEditor } from "./SequenceEditor";
import s from "../campaigns.module.css";

export interface StepRow { position: number; channel: string; waitDays: number; audienceRule: string; contentItemId: number | null }

export function StepsSection({ slug, kind, status, steps, assets, emailFirst = true }: { slug: string; kind: CampaignKind; status: string; steps: StepRow[]; assets: AssetState[]; emailFirst?: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SeqRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const byId = new Map(assets.map((a) => [a.id, a]));
  const closed = status === "stopped" || status === "done";

  function start() {
    setDraft(unfoldSteps(steps.map((st) => ({ channel: st.channel as StepDraft["channel"], wait_days: st.waitDays, audience_rule: st.audienceRule as StepDraft["audience_rule"], content_item_id: st.contentItemId }))));
    setEditing(true);
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const folded = foldRows(draft);
      if ("error" in folded) return setError(folded.error);
      const r = await saveStepsAction(slug, folded.steps);
      if ("error" in r) return setError(r.error);
      setEditing(false);
      router.refresh();
    } catch {
      setError("Network error, try again");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Steps" count={(!editing && steps.length) || undefined} action={!editing && !closed && <button type="button" className="btn-text" onClick={start}>Edit</button>}>
      {editing ? (
        <div className={f.form}>
          <SequenceEditor rows={draft} onChange={setDraft} touchKinds={channelsFor(kind).filter((c): c is "email" | "call" => c === "email" || c === "call")} assets={assets} emailFirst={emailFirst && kind === "sequence"} />
          {status !== "draft" && <p className={f.hint}>After saving the campaign goes back to draft; Áron has to approve it again.</p>}
          {error && <p className={f.error} role="alert">{error}</p>}
          <div className={f.actions}>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>Save steps</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : steps.length === 0 ? (
        <p className={f.hint}>No steps.</p>
      ) : (
        <ol className={s.steps}>
          {steps.map((st) => {
            const a = st.contentItemId != null ? byId.get(st.contentItemId) : undefined;
            return (
              <li key={st.position} className={s.step}>
                <span className={s.no}>{st.position}</span>
                <span>{stepLine(st)}</span>
                {a ? <Link href={`/marketing/${a.id}`} className={s.state} data-s={a.status}>{a.title}{a.version ? ` v${a.version}` : ""}: {assetStateLabel(a.status)}</Link> : <span className={s.state}>no content</span>}
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}
