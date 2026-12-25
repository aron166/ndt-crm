"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { REPLY_TYPE_LABEL } from "@/lib/outreach/labels";
import { STATUS_LABELS } from "@/lib/marketing/types";
import { outreachStatsHref } from "@/lib/campaigns/labels";
import k from "@/components/astryx/page.module.css";
import s from "./dashboard.module.css";
import type { CampaignStats, CampaignStepTemplate } from "@/app/actions/outreach-campaigns";

const TIER_ORDER = ["A", "B", "C", "D", "E", "none"] as const;

function fmtPct(v: number | null): string {
  if (v === null) return "–";
  return `${(v * 100).toFixed(1)}%`;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={k.card}>
      <div className={k.strong}>{title}</div>
      {children}
    </div>
  );
}

function Stat({ title, value }: { title: string; value: string | number }) {
  return (
    <div className={k.card}>
      <div className={k.stat}>
        <span className={k.statK}>{title}</span>
        <span className={k.statV}>{value}</span>
      </div>
    </div>
  );
}

function Row({ label, value, valueColor }: { label: string; value: string | number; valueColor?: string }) {
  return (
    <div className={k.kv}>
      <span>{label}</span>
      <span className={k.num} style={{ color: valueColor, fontWeight: 500 }}>{value}</span>
    </div>
  );
}

function TargetRow({ label, met }: { label: string; met: boolean }) {
  return (
    <Row
      label={label}
      value={met ? "met" : "not yet"}
      valueColor={met ? "var(--ui-success-text)" : "var(--ui-text-muted)"}
    />
  );
}

export default function CampaignDashboard({
  campaigns,
  senders,
  campaign,
  senderUserId,
  wave,
  stats,
  stepTemplates,
}: {
  campaigns: string[];
  senders: { id: number; name: string }[];
  campaign: string;
  senderUserId: number | null;
  wave: number | null;
  stats: CampaignStats | null;
  stepTemplates: CampaignStepTemplate[];
}) {
  const router = useRouter();

  function navigate(next: { campaign?: string; sender?: number | null; wave?: number | null }) {
    const params = new URLSearchParams();
    const c = next.campaign ?? campaign;
    const s = next.sender !== undefined ? next.sender : senderUserId;
    const w = next.wave !== undefined ? next.wave : wave;
    if (c) params.set("campaign", c);
    if (s != null) params.set("sender", String(s));
    if (w != null) params.set("wave", String(w));
    router.push(outreachStatsHref(params));
  }

  // Rendered inside the campaigns hub (type=outreach), which owns the page header.
  return (
    <div>
      <div className={s.embeddedFilters} aria-label="Send filters">
            <select
              className={s.field}
              aria-label="Campaign"
              value={campaign}
              onChange={(e) => navigate({ campaign: e.target.value })}
            >
              {campaigns.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              className={s.field}
              aria-label="Sender"
              value={senderUserId ?? ""}
              onChange={(e) => navigate({ sender: e.target.value ? parseInt(e.target.value, 10) : null })}
            >
              <option value="">All senders</option>
              {senders.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select
              className={s.field}
              aria-label="Wave"
              value={wave ?? ""}
              onChange={(e) => navigate({ wave: e.target.value ? parseInt(e.target.value, 10) : null })}
            >
              <option value="">All waves</option>
              {(stats?.waves ?? []).map((w) => (
                <option key={w} value={w}>Wave {w}</option>
              ))}
            </select>
      </div>

      <div className={s.stack}>
        <section className={k.group}>
          <div className={k.groupHead}>
            <h2 className={k.groupTitle}>Templates by step</h2>
          </div>
          {stepTemplates.map((st) => (
            <div key={st.step} className={k.row} data-u={st.template ? (st.template.live ? "done" : undefined) : undefined}>
              <span className={k.bar} />
              <div className={k.cell}>
                {st.template ? (
                  <Link href={`/marketing/${st.template.itemId}`} className={k.name}>
                    {st.template.title}
                  </Link>
                ) : (
                  <span className={k.muted}>No template for this step</span>
                )}
                <span className={k.muted}>Touch {st.step}</span>
              </div>
              <div className={k.cell}>
                {st.template && (
                  <span className={k.muted}>
                    {STATUS_LABELS[st.template.status as keyof typeof STATUS_LABELS] ?? st.template.status}
                  </span>
                )}
              </div>
              <div className={k.cell}>
                {st.template && (
                  <span className={k.strong} style={{ color: st.template.live ? "var(--ui-success-text)" : "var(--ui-text-muted)" }}>
                    {st.template.live ? "Live" : "Not live"}
                  </span>
                )}
              </div>
              <div className={k.cellEnd}>
                {st.template && st.staleCount > 0 && (
                  <span className={k.muted} style={{ color: "var(--ui-warning-text)" }}>
                    {st.staleCount} {st.staleCount === 1 ? "draft" : "drafts"} from an older template version
                  </span>
                )}
              </div>
            </div>
          ))}
        </section>

        {!stats ? (
          <div className={`${k.empty} ${s.emptyC}`}>
            No data for this campaign.
          </div>
        ) : (
          <div className={k.cards}>
            <Card title="Companies contacted">
              <Row label="Companies" value={`${stats.companiesContacted} / ${stats.targetsTotal}`} />
              {stats.audienceTotal != null && (
                <Row label="Audience" value={stats.audienceTotal} />
              )}
            </Card>

            <Card title="Touches sent">
              {stats.sentByStep.map((n, i) => (
                <Row key={i} label={`Touch ${i + 1}`} value={n} />
              ))}
            </Card>

            <Card title="Replies by touch">
              {stats.repliesByStep.map((n, i) => (
                <Row key={i} label={`Touch ${i + 1}`} value={n} />
              ))}
            </Card>

            <Card title="Replies by type">
              {Object.entries(stats.repliesByType).map(([type, n]) => (
                <Row key={type} label={REPLY_TYPE_LABEL[type as keyof typeof REPLY_TYPE_LABEL] ?? type} value={n} />
              ))}
            </Card>

            <Stat title="Reply rate" value={fmtPct(stats.replyRate)} />
            <Stat title="Calls" value={stats.calls} />
            <Stat title="Meetings / demos" value={stats.meetings} />

            <Card title="Leads by tier">
              {TIER_ORDER.map((t) => (
                <Row key={t} label={t === "none" ? "No tier" : t} value={stats.leadsByTier[t] ?? 0} />
              ))}
            </Card>

            <Stat title="Won" value={stats.won} />

            <Card title="Targets">
              <TargetRow label="Reply rate (target: ≥25%)" met={stats.targets.replyRate} />
              <TargetRow label="Calls (target: ≥4)" met={stats.targets.calls} />
              <TargetRow label="A/B tier leads (target: ≥1)" met={stats.targets.tierAB} />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
