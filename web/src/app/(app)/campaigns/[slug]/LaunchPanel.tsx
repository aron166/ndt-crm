"use client";
// Launch: audience with exclusions, steps with their approved asset versions, daily cap, dates,
// and the one approve-and-launch action, which only Áron's session can press (the service checks
// it again). Any later change of members, steps, cap or the outbound switch sends the campaign
// back to draft.

import { useState } from "react";
import { useRouter } from "next/navigation";
import k from "@/components/astryx/page.module.css";
import { en } from "@/lib/en";
import { stepLine } from "@/lib/campaigns/labels";
import type { AssetState } from "@/lib/campaigns/hub";
import { approveCampaignAction, setCampaignStatusAction, updateCampaignAction } from "@/app/actions/campaign-hub";
import { assetStateLabel } from "@/lib/campaigns/labels";
import { ROUTE_LABELS, routeRefusal, type SendRoute } from "@/lib/campaigns/send-route";
import type { StepRow } from "./StepsSection";
import s from "../campaigns.module.css";

export interface LaunchData {
  slug: string; status: string; dailyCap: number; startsOn: string | null; endsOn: string | null;
  outboundAutomations: boolean; scheduledSending: boolean; approvedAt: string | null; previewHash: string;
  steps: StepRow[]; assets: AssetState[]; members: Record<string, number>;
  /** Segment variants of the e-mail steps (lib/campaigns/preview campaignVariants). */
  variants?: { step: number; segment: string; itemId: number; status: string }[];
  /** How the e-mails leave; absent means Resend (a pre-route campaign). */
  route?: SendRoute;
  /** True for cold e-mail on a prospect list (Resend refuses it). */
  prospectEmail?: boolean;
}

/** What still blocks a launch, in the service's order (approveCampaign is the final word). */
export function launchBlockers(d: Pick<LaunchData, "status" | "steps" | "assets" | "members" | "variants" | "route" | "prospectEmail">): string[] {
  const out: string[] = [];
  if (d.status !== "draft" && d.status !== "paused") out.push(d.status === "running" ? "The campaign is already running" : "Closed campaign");
  const refusal = routeRefusal(d.route ?? "resend", d.prospectEmail === true);
  if (refusal) out.push(en(refusal));
  if (d.steps.length === 0) out.push("No steps");
  const byId = new Map(d.assets.map((a) => [a.id, a]));
  for (const st of d.steps) {
    const a = st.contentItemId != null ? byId.get(st.contentItemId) : undefined;
    // Segment variants stand in for the step's own asset; every one must be live (service.approveCampaign).
    const vars = (d.variants ?? []).filter((v) => v.step === st.position);
    const open = vars.filter((v) => v.status !== "live");
    if (open.length) out.push(`Step ${st.position}: segment variants not approved yet: ${open.length} (${open.map((v) => v.segment).join(", ")})`);
    if (st.channel === "email" && !a && vars.length === 0) out.push(`Step ${st.position}: no email content`);
    else if (a && a.status !== "live") out.push(`Step ${st.position}: content not approved yet`);
  }
  if (!(d.members.queued > 0)) out.push("No member is ready");
  return out;
}

const AUDIENCE: { key: string; label: string }[] = [
  { key: "queued", label: "ready" },
  { key: "needs_email", label: "needs an email" },
  { key: "needs_contact", label: "no contact details" },
  { key: "promoted", label: "became a lead" },
  { key: "declined", label: "declined" },
  { key: "unreachable", label: "unreachable" },
  { key: "excluded", label: "excluded" },
];

export function LaunchPanel({ d, isAron }: { d: LaunchData; isAron: boolean }) {
  const router = useRouter();
  // The cap is typed as text and clamped on save, so clearing the field does not turn "20" into "120" (Vanda #190-1).
  const [capText, setCapText] = useState(String(d.dailyCap));
  const cap = Math.max(1, Math.min(200, Number(capText) || 1));
  const [from, setFrom] = useState(d.startsOn ?? "");
  const [to, setTo] = useState(d.endsOn ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const byId = new Map(d.assets.map((a) => [a.id, a]));
  const blockers = launchBlockers(d);
  const total = Object.values(d.members).reduce((a, b) => a + b, 0);
  const live = d.status === "running";

  async function run(fn: () => Promise<{ ok: true } | { error: string }>, done: string) {
    setBusy(true);
    setMsg(null);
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

  const settingsChanged = capText !== String(d.dailyCap) || from !== (d.startsOn ?? "") || to !== (d.endsOn ?? "");
  const assetsLine = d.steps.map((st) => {
    const a = st.contentItemId != null ? byId.get(st.contentItemId) : undefined;
    return a ? `${a.title}${a.version ? ` v${a.version}` : ""}` : null;
  }).filter(Boolean).join(", ");

  return (
    <div className={k.split}>
      <div>
        <section className={k.section} aria-label="Audience">
          <h2 className={k.groupTitle}>Audience</h2>
          <div className={s.counts}>
            {AUDIENCE.filter((a) => a.key === "queued" || (d.members[a.key] ?? 0) > 0).map((a) => (
              <div key={a.key} className={k.stat}><span className={k.statV}>{d.members[a.key] ?? 0}</span><span className={k.statK}>{a.label}</span></div>
            ))}
          </div>
          <p className={k.muted}>Excluded on load: anyone with an open lead, and suppressed addresses. Anyone who becomes a lead drops off the daily list.</p>
        </section>
        <section className={k.section} aria-label="Steps and content">
          <h2 className={k.groupTitle}>Steps</h2>
          <ol className={s.steps}>
            {d.steps.map((st) => {
              const a = st.contentItemId != null ? byId.get(st.contentItemId) : undefined;
              return (
                <li key={st.position} className={s.step}>
                  <span className={s.stepNo}>{st.position}</span>
                  <span>{stepLine(st)}</span>
                  <span className={s.state} data-s={a?.status}>{a ? `${a.title}${a.version ? ` v${a.version}` : ""}: ${assetStateLabel(a.status)}` : (d.variants ?? []).some((v) => v.step === st.position) ? `Segment variants: ${(d.variants ?? []).filter((v) => v.step === st.position).length}` : "no content"}</span>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
      <div>
        <section className={k.section} aria-label="Cap and dates">
          <h2 className={k.groupTitle}>Daily cap and dates</h2>
          <label className={s.field}><span>Daily cap (calls)</span>
            <input className={s.input} type="number" min={1} max={200} value={capText} onChange={(e) => setCapText(e.target.value)} />
          </label>
          <div className={k.filters}>
            <label className={s.field}><span>Start</span><input className={s.input} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className={s.field}><span>End</span><input className={s.input} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <p className={k.muted}>The list is worked out each morning, no tasks are made ahead; it is empty before the start and after the end. Outbound automations (email, webhook) on promotion: {d.outboundAutomations ? "on" : "off"}.</p>
          <p className={k.muted}>
            Scheduled sending: {d.scheduledSending ? "on" : "off"}.{" "}
            <button type="button" className={k.btn} disabled={busy || (!d.scheduledSending && !isAron)}
              onClick={() => run(() => updateCampaignAction(d.slug, { scheduled_sending: !d.scheduledSending }), d.scheduledSending ? "Scheduled sending off" : "Scheduled sending on")}>
              {d.scheduledSending ? "Turn off" : "Turn on"}
            </button>
          </p>
          {settingsChanged && (
            <button type="button" className={k.btn} disabled={busy}
              onClick={() => run(() => updateCampaignAction(d.slug, { daily_cap: cap, starts_on: from || null, ends_on: to || null }), d.status !== "draft" && cap !== d.dailyCap ? "Saved; the campaign is a draft again" : "Saved")}>
              Save cap and dates
            </button>
          )}
        </section>
        <section className={k.section} aria-label="Approval">
          <p className={s.confirm}>
            You are approving: companies {total} ({d.members.queued ?? 0} ready), steps {d.steps.length}, {d.dailyCap} a day{assetsLine ? `, ${assetsLine}` : ""}, send route: {ROUTE_LABELS[d.route ?? "resend"]}. Any change makes the campaign a draft again.
          </p>
          {blockers.length > 0 && <ul className={`${k.muted} ${s.blockers}`}>{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
          {live ? (
            <div className={k.actions}>
              <button type="button" className={k.btn} disabled={busy} onClick={() => run(() => setCampaignStatusAction(d.slug, "paused"), "Paused")}>Pause</button>
              <button type="button" className={k.btn} disabled={busy} onClick={() => run(() => setCampaignStatusAction(d.slug, "stopped"), "Stopped")}>Stop</button>
            </div>
          ) : (
            <div className={k.actions}>
              {d.status === "paused" && <button type="button" className={k.btn} disabled={busy} onClick={() => run(() => setCampaignStatusAction(d.slug, "stopped"), "Stopped")}>Stop</button>}
              <button type="button" className={`${k.btn} ${k.btnPrimary}`} disabled={busy || !isAron || blockers.length > 0 || settingsChanged}
                onClick={() => run(() => approveCampaignAction(d.slug, d.previewHash), "Launched")}>
                Approve and launch
              </button>
              {!isAron && <span className={k.muted}>Áron only</span>}
            </div>
          )}
          {d.approvedAt && <p className={k.muted}>Last approved: {new Date(d.approvedAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>}
          {msg && <p className={msg.ok ? s.ok : s.err} role="status">{msg.text}</p>}
        </section>
      </div>
    </div>
  );
}
