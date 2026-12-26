import type { CampaignStats, CampaignStepTemplate } from "@/app/actions/outreach-campaigns";
import { Columns } from "@/components/frame/Columns";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import { STATUS_LABELS, type ContentStatus } from "@/lib/marketing/types";
import { REPLY_TYPE_LABEL } from "@/lib/outreach/labels";

const TIERS = ["A", "B", "C", "D", "E", "none"];
const Count = ({ n }: { n: number }) => <span className={n ? undefined : f.muted}>{n}</span>;

function Target({ goal, met }: { goal: string; met: boolean }) {
  return <span className={f.muted}>, goal {goal}, {met ? "met" : "not yet"}</span>;
}

/** Where the newest version stands. The approved one goes on being sent until the next is approved. */
const stateOf = (t: { status: string; live: boolean }) => `${STATUS_LABELS[t.status as ContentStatus] ?? t.status}${t.live && t.status !== "live" ? ", live version in use" : ""}`;

/** What went out in one campaign and what came back. */
export function Sending({ stats, steps }: { stats: CampaignStats | null; steps: CampaignStepTemplate[] }) {
  const cols: Col<CampaignStepTemplate>[] = [
    { key: "state", label: "Template", width: 290, phone: "state", cell: (t) => (t.template ? stateOf(t.template) : "") },
    ...(stats ? [
      { key: "sent", label: "Sent", width: 72, num: true, cell: (t: CampaignStepTemplate) => <Count n={stats.sentByStep[t.step - 1] ?? 0} /> },
      { key: "replies", label: "Replies", width: 80, num: true, cell: (t: CampaignStepTemplate) => <Count n={stats.repliesByStep[t.step - 1] ?? 0} /> },
    ] satisfies Col<CampaignStepTemplate>[] : []),
  ];
  const old = (t: CampaignStepTemplate) => (t.template && t.staleCount > 0 ? `${t.staleCount} ${t.staleCount === 1 ? "draft" : "drafts"} from an older version` : null);
  const types = stats ? Object.entries(stats.repliesByType) : [];
  return (
    <Columns label="Results" side={!stats ? <Section title="Results"><p className={f.hint}>Nothing was sent in this campaign.</p></Section> : <>
      <Section title="Results">
        <Facts>
          <Fact label="Contacted">{stats.companiesContacted} of {stats.targetsTotal} companies</Fact>
          {stats.audienceTotal != null && <Fact label="Audience">{stats.audienceTotal}</Fact>}
          <Fact label="Reply rate">{stats.replyRate == null ? "-" : `${(stats.replyRate * 100).toFixed(1)}%`}<Target goal="25%" met={stats.targets.replyRate} /></Fact>
          <Fact label="Calls">{stats.calls}<Target goal="4" met={stats.targets.calls} /></Fact>
          <Fact label="Meetings">{stats.meetings}</Fact>
          <Fact label="Won">{stats.won}</Fact>
        </Facts>
      </Section>
      <Section title="New opportunities by tier">
        <Facts>{TIERS.map((t) => <Fact key={t} label={t === "none" ? "No tier" : `Tier ${t}`}>{stats.leadsByTier[t] ?? 0}</Fact>)}</Facts>
        <p className={f.hint}>Goal: one in tier A or B, {stats.targets.tierAB ? "met" : "not yet"}.</p>
      </Section>
      {types.length > 0 && <Section title="Replies by type"><Facts>{types.map(([type, n]) => <Fact key={type} label={REPLY_TYPE_LABEL[type as keyof typeof REPLY_TYPE_LABEL] ?? type}>{n}</Fact>)}</Facts></Section>}
    </>}>
      <Section title="Touches">
        <div className={f.flush}>
          <Table label="Touches" rows={steps} cols={cols} rowKey={(t) => t.step} nameLabel="Touch" name={(t) => `${t.step}. ${t.template?.title ?? "No template"}`} about={old} phone={(t) => [stats && `${stats.sentByStep[t.step - 1] ?? 0} sent, ${stats.repliesByStep[t.step - 1] ?? 0} replies`, old(t)].filter(Boolean).join(", ")} href={(t) => (t.template ? `/marketing/${t.template.itemId}` : null)} />
        </div>
      </Section>
    </Columns>
  );
}
