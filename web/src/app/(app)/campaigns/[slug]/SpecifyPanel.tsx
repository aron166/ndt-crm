"use client";
// "Specify with AI": what an agent proposed through POST /api/campaigns/:slug/specify (app
// key, proposals only) and where each proposed asset is in the content approval pipeline. A
// person adopts the brief or the steps; nobody launches from here.

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Field } from "@/components/frame/Field";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { assetStateLabel, stepLine } from "@/lib/campaigns/labels";
import { adoptProposedStepsAction, requestSpecificationAction, updateCampaignAction } from "@/app/actions/campaign-hub";
import type { AssetState } from "@/lib/campaigns/hub";
import s from "../campaigns.module.css";
import { Said, type SaidMessage } from "../Said";

const BRIEF_LABEL: Record<string, string> = { offer: "Goal and offer", audience: "Audience", angle: "Angle" };

export interface Proposal {
  brief?: Record<string, unknown> | null;
  steps?: { channel: string; wait_days?: number; audience_rule?: string }[] | null;
  assets?: { item_id: number; step_position: number | null }[];
  note?: string | null;
  proposed_by?: string;
  proposed_at?: string;
}

/**
 * `editable`: the brief can be adopted (not part of the approval). `canAdoptSteps`: only on a draft
 * with per-member steps, since adopting steps on a running campaign silently resets it (Vanda #189-1, -2).
 */
export function SpecifyPanel({ slug, proposal, assets, editable, canAdoptSteps = false, missing = [], openRequest = false, canRequest = false }: {
  slug: string; proposal: Proposal | null; assets: AssetState[]; editable: boolean; canAdoptSteps?: boolean;
  /** What the campaign still lacks (labels.missingForSpec), prefilled into a request. */
  missing?: string[];
  /** An open specification request (a task an agent lists through GET /api/specification-requests). */
  openRequest?: boolean;
  /** Requests only on a draft or paused campaign (the specify endpoint refuses a running one). */
  canRequest?: boolean;
}) {
  const router = useRouter();
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<SaidMessage>(null);
  const byId = new Map(assets.map((a) => [a.id, a]));

  async function run(fn: () => Promise<{ ok: true } | { error: string }>, done: string) {
    setBusy(true);
    try {
      const r = await fn();
      setMsg("error" in r ? { ok: false, text: r.error } : { ok: true, text: done });
      if (!("error" in r)) router.refresh();
    } catch {
      setMsg({ ok: false, text: "Network error, try again" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Specify with AI" count={proposal?.proposed_by && `by ${proposal.proposed_by}${proposal.proposed_at ? `, ${proposal.proposed_at.slice(0, 10)}` : ""}`}>
      <div className={f.form}>
        <p className={f.hint}>An agent proposes, a person adopts. Its content goes to approval; it cannot launch.</p>
        {!proposal ? <p className={f.hint}>No proposal yet.</p> : (
          <>
            {proposal.brief && <Facts>{Object.entries(proposal.brief).map(([key, v]) => <Fact key={key} label={BRIEF_LABEL[key] ?? key}>{typeof v === "string" ? v : JSON.stringify(v)}</Fact>)}</Facts>}
            {proposal.steps && proposal.steps.length > 0 && (
              <ol className={s.steps} aria-label="Proposed steps">{proposal.steps.map((st, i) => <li key={i} className={s.step}><span className={s.no}>{i + 1}</span><span>{stepLine(st)}</span></li>)}</ol>
            )}
            {(proposal.assets ?? []).length > 0 && (
              <ul className={f.lines} aria-label="Proposed content">
                {(proposal.assets ?? []).map((a) => {
                  const it = byId.get(a.item_id);
                  return (
                    <li key={a.item_id} className={s.item}>
                      <Link href={`/marketing/${a.item_id}`} className={f.link}>{it?.title ?? `Item #${a.item_id}`}{a.step_position ? `, step ${a.step_position}` : ""}</Link>
                      <span className={s.state} data-s={it?.status}>Content: {it ? assetStateLabel(it.status) : "not found"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {proposal.note && <p className={f.hint}>{proposal.note}</p>}
            {editable && (proposal.brief || (canAdoptSteps && proposal.steps?.length)) && (
              <div className={f.actions}>
                {proposal.brief && <button type="button" className="btn" disabled={busy} onClick={() => run(() => updateCampaignAction(slug, { adopt_brief_proposal: true }), "Brief adopted")}>Adopt brief</button>}
                {canAdoptSteps && proposal.steps && proposal.steps.length > 0 && <button type="button" className="btn" disabled={busy} onClick={() => run(() => adoptProposedStepsAction(slug), "Steps adopted; the campaign is a draft")}>Adopt steps</button>}
              </div>
            )}
          </>
        )}
        {canRequest && (
          <>
            {openRequest && <p className={f.hint}>An open request is waiting for an agent (Tasks). The agent closes it with its reply.</p>}
            {ask == null ? (
              <div><button type="button" className="btn" disabled={busy} onClick={() => setAsk(missing.length ? `Missing: ${missing.join(", ")}.` : "")}>{openRequest ? "Update request" : "Ask an agent"}</button></div>
            ) : (
              <>
                <Field label="What do you want from the agent?"><textarea className="input-ds" rows={5} value={ask} maxLength={2000} disabled={busy} onChange={(e) => setAsk(e.target.value)} /></Field>
                <div className={f.actions}>
                  <button type="button" className="btn primary" disabled={busy || !ask.trim()}
                    onClick={() => run(async () => { const r = await requestSpecificationAction(slug, ask); if ("ok" in r) setAsk(null); return r; }, "Request saved: an agent sees it through the API and replies with a proposal")}>
                    Send request
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
                </div>
              </>
            )}
          </>
        )}
        <Said msg={msg} />
        <details className={s.fold}>
          <summary>For agents</summary>
          <p className={s.code}>GET /api/specification-requests, then POST /api/campaigns/{slug}/specify (app key, proposal only)</p>
        </details>
      </div>
    </Section>
  );
}
