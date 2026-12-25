"use client";
// "Specify with AI": what an agent proposed through POST /api/campaigns/:slug/specify (app
// key, proposals only) and where each proposed asset is in the content approval pipeline. A
// person adopts the brief or the steps; nobody launches from here.

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import k from "@/components/astryx/page.module.css";
import { assetStateLabel, stepLine } from "@/lib/campaigns/labels";
import { adoptProposedStepsAction, requestSpecificationAction, updateCampaignAction } from "@/app/actions/campaign-hub";
import type { AssetState } from "@/lib/campaigns/hub";
import s from "../campaigns.module.css";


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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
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
    <section className={s.panel} aria-label="Specify with AI">
      <div className={s.panelHead}>
        <h2 className={k.groupTitle}>Specify with AI</h2>
        {proposal?.proposed_by && <span className={k.muted}>proposed by: {proposal.proposed_by}{proposal.proposed_at ? `, ${proposal.proposed_at.slice(0, 10)}` : ""}</span>}
      </div>
      <p className={k.muted}>An agent can propose a brief, steps and content at the endpoint below. All content goes into the approval queue; it cannot launch.</p>
      {!proposal ? (
        <p className={k.muted}>No proposal yet.</p>
      ) : (
        <>
          {proposal.brief && (
            <div>
              <div className={k.strong}>Proposed brief</div>
              {Object.entries(proposal.brief).map(([key, v]) => (
                <div key={key} className={k.kv}><span>{BRIEF_LABEL[key] ?? key}</span><span>{typeof v === "string" ? v : JSON.stringify(v)}</span></div>
              ))}
            </div>
          )}
          {proposal.steps && proposal.steps.length > 0 && (
            <div>
              <div className={k.strong}>Proposed steps</div>
              <ol style={{ margin: "4px 0 0", paddingLeft: 20 }}>{proposal.steps.map((st, i) => <li key={i}>{stepLine(st)}</li>)}</ol>
            </div>
          )}
          {(proposal.assets ?? []).length > 0 && (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {(proposal.assets ?? []).map((a) => {
                const it = byId.get(a.item_id);
                return (
                  <li key={a.item_id} className={k.kv}>
                    <Link href={`/marketing/${a.item_id}`} className={k.link}>{it?.title ?? `Item #${a.item_id}`}{a.step_position ? `, step ${a.step_position}` : ""}</Link>
                    <span className={s.state} data-s={it?.status}>Content: {it ? assetStateLabel(it.status) : "not found"}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {proposal.note && <p className={k.muted}>{proposal.note}</p>}
          {editable && (
            <div className={k.actions}>
              {proposal.brief && <button type="button" className={k.btn} disabled={busy} onClick={() => run(() => updateCampaignAction(slug, { adopt_brief_proposal: true }), "Brief adopted")}>Adopt brief</button>}
              {canAdoptSteps && proposal.steps && proposal.steps.length > 0 && <button type="button" className={k.btn} disabled={busy} onClick={() => run(() => adoptProposedStepsAction(slug), "Steps adopted; the campaign is a draft")}>Adopt steps</button>}
            </div>
          )}
        </>
      )}
      {canRequest && (
        <div>
          {openRequest && <p className={k.muted}>An open request is waiting for an agent (Tasks). The agent closes it with its reply.</p>}
          {ask == null ? (
            <button type="button" className={k.btn} disabled={busy} onClick={() => setAsk(missing.length ? `Missing: ${missing.join(", ")}.` : "")}>
              {openRequest ? "Update request" : "Ask an agent"}
            </button>
          ) : (
            <div className={s.field}>
              <label className={s.field}>
                <span>What do you want from the agent?</span>
                <textarea className={s.input} value={ask} maxLength={2000} disabled={busy} onChange={(e) => setAsk(e.target.value)} />
              </label>
              <div className={k.actions}>
                <button type="button" className={`${k.btn} ${k.btnPrimary}`} disabled={busy || !ask.trim()}
                  onClick={() => run(async () => { const r = await requestSpecificationAction(slug, ask); if ("ok" in r) setAsk(null); return r; }, "Request saved: an agent sees it through the API and replies with a proposal")}>
                  Send request
                </button>
                <button type="button" className={k.btn} disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
      {msg && <p className={msg.ok ? s.ok : s.err} role="status">{msg.text}</p>}
      <p className={s.code}>For agents: GET /api/specification-requests, then POST /api/campaigns/{slug}/specify (app key, proposal only)</p>
    </section>
  );
}
