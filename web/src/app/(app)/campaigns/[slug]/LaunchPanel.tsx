"use client";
// Launch: audience with exclusions, steps with their approved asset versions, daily cap, dates,
// and the one approve-and-launch action, which only Áron's session can press (the service checks
// it again). Any later change of members, steps, cap or the outbound switch sends the campaign
// back to draft.

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Columns } from "@/components/frame/Columns";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Field } from "@/components/frame/Field";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { en } from "@/lib/en";
import { stepLine } from "@/lib/campaigns/labels";
import type { AssetState } from "@/lib/campaigns/hub";
import { approveCampaignAction, setCampaignStatusAction, updateCampaignAction } from "@/app/actions/campaign-hub";
import { assetStateLabel } from "@/lib/campaigns/labels";
import { ROUTE_LABELS, routeRefusal, type SendRoute } from "@/lib/campaigns/send-route";
import type { StepRow } from "./StepsSection";
import s from "../campaigns.module.css";
import { Said, type SaidMessage } from "../Said";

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
  { key: "queued", label: "Ready" },
  { key: "needs_email", label: "Need an email" },
  { key: "needs_contact", label: "No contact" },
  { key: "promoted", label: "Became sales" },
  { key: "declined", label: "Declined" },
  { key: "unreachable", label: "Unreachable" },
  { key: "excluded", label: "Excluded" },
];

export function LaunchPanel({ d, isAron, children }: { d: LaunchData; isAron: boolean; /** What the email step would send. */ children?: ReactNode }) {
  const router = useRouter();
  // The cap is typed as text and clamped on save, so clearing the field does not turn "20" into "120" (Vanda #190-1).
  const [capText, setCapText] = useState(String(d.dailyCap));
  const cap = Math.max(1, Math.min(200, Number(capText) || 1));
  const [from, setFrom] = useState(d.startsOn ?? "");
  const [to, setTo] = useState(d.endsOn ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<SaidMessage>(null);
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

  const asset = (st: StepRow) => {
    const a = st.contentItemId != null ? byId.get(st.contentItemId) : undefined;
    if (a) return { status: a.status, text: `${a.title}${a.version ? ` v${a.version}` : ""}: ${assetStateLabel(a.status)}` };
    const variants = (d.variants ?? []).filter((v) => v.step === st.position).length;
    return { status: undefined, text: variants ? `Segment variants: ${variants}` : "no content" };
  };
  const stop = <button type="button" className="btn" disabled={busy} onClick={() => run(() => setCampaignStatusAction(d.slug, "stopped"), "Stopped")}>Stop</button>;

  return (
    <Columns label="Approval" side={<>
      <Section title="Approval">
        <div className={f.form}>
          <p className={f.text}>
            You are approving: companies {total} ({d.members.queued ?? 0} ready), steps {d.steps.length}, {d.dailyCap} a day{assetsLine ? `, ${assetsLine}` : ""}, send route: {ROUTE_LABELS[d.route ?? "resend"]}. Any change makes the campaign a draft again.
          </p>
          {blockers.length > 0 && <ul className={s.blockers} aria-label="What is missing">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
          <div className={f.actions}>
            {live ? <><button type="button" className="btn" disabled={busy} onClick={() => run(() => setCampaignStatusAction(d.slug, "paused"), "Paused")}>Pause</button>{stop}</> : <>
              <button type="button" className="btn primary" disabled={busy || !isAron || blockers.length > 0 || settingsChanged} onClick={() => run(() => approveCampaignAction(d.slug, d.previewHash), "Launched")}>Approve and launch</button>
              {d.status === "paused" && stop}
              {!isAron && <span className={f.muted}>Áron only</span>}
            </>}
          </div>
          <Said msg={msg} />
          {d.approvedAt && <p className={f.hint}>Last approved: {new Date(d.approvedAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>}
        </div>
      </Section>
      <Section title="Daily cap and dates">
        <div className={f.form}>
          <Field label="Daily cap (calls)"><input className="input-ds" type="number" min={1} max={200} value={capText} onChange={(e) => setCapText(e.target.value)} /></Field>
          <Field label="Start"><input className="input-ds" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="End" hint="The list is worked out each morning; before the start and after the end it is empty."><input className="input-ds" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          {settingsChanged && (
            <div><button type="button" className="btn" disabled={busy}
              onClick={() => run(() => updateCampaignAction(d.slug, { daily_cap: cap, starts_on: from || null, ends_on: to || null }), d.status !== "draft" && cap !== d.dailyCap ? "Saved; the campaign is a draft again" : "Saved")}>
              Save cap and dates
            </button></div>
          )}
        </div>
      </Section>
      <Section title="Scheduled sending" count={d.scheduledSending ? "on" : "off"} action={
        <button type="button" className="btn-text" disabled={busy || (!d.scheduledSending && !isAron)}
          onClick={() => run(() => updateCampaignAction(d.slug, { scheduled_sending: !d.scheduledSending }), d.scheduledSending ? "Scheduled sending off" : "Scheduled sending on")}>
          {d.scheduledSending ? "Turn off" : "Turn on"}
        </button>
      }>
        <p className={f.hint}>Automations that send an email or a webhook when a member becomes a sale: {d.outboundAutomations ? "on" : "off"}.</p>
      </Section>
    </>}>
      <Section title="Members" count={total}>
        <Facts>{AUDIENCE.filter((a) => a.key === "queued" || (d.members[a.key] ?? 0) > 0).map((a) => <Fact key={a.key} label={a.label}>{d.members[a.key] ?? 0}</Fact>)}</Facts>
        <p className={`${f.hint} ${s.after}`}>Anyone with an open sale and every suppressed address was left out when the list was loaded.</p>
      </Section>
      <Section title="Steps" count={d.steps.length || undefined}>
        <ol className={s.steps}>
          {d.steps.map((st) => {
            const a = asset(st);
            return <li key={st.position} className={s.step}><span className={s.no}>{st.position}</span><span>{stepLine(st)}</span><span className={s.state} data-s={a.status}>{a.text}</span></li>;
          })}
        </ol>
      </Section>
      {children}
    </Columns>
  );
}
