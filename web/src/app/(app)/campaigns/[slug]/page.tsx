// Campaigns > <campaign>. Overview: progress, brief, audience, steps, AI specification. Ad and organic
// kinds are content only for now: their assets and hand-entered numbers, no launch button.
import Link from "next/link";
import { notFound } from "next/navigation";
import { listSenders } from "@/app/actions/outreach-campaigns";
import { SettingsGate } from "@/components/access/Access";
import { Progress } from "@/components/campaigns/Progress";
import { Columns } from "@/components/frame/Columns";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";
import { getActor } from "@/lib/actor";
import { CAMPAIGN_TRIGGERS } from "@/lib/automations/types";
import { campaignPage, memberRows } from "@/lib/campaigns/hub";
import { assetStateLabel, isContentOnly, kindLabel, missingForSpec } from "@/lib/campaigns/labels";
import { campaignEmailCheck } from "@/lib/campaigns/preview";
import { audienceOf, type CampaignKind } from "@/lib/campaigns/rules";
import { isProspectEmail } from "@/lib/campaigns/send-route";
import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { mailboxConfig } from "@/lib/integrations/mailbox";
import { getLeadStatuses } from "@/lib/leads/queries";
import { CampaignState } from "../CampaignState";
import s from "../campaigns.module.css";
import { AudiencePanel } from "./AudiencePanel";
import { CampaignAutomations } from "./CampaignAutomations";
import { ContentNumbers } from "./ContentNumbers";
import { EmailCheck } from "./EmailCheck";
import { LaunchPanel } from "./LaunchPanel";
import { MemberList } from "./MemberList";
import { MemberLoad } from "./MemberLoad";
import { SpecifyPanel, type Proposal } from "./SpecifyPanel";
import { StepsSection } from "./StepsSection";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string; m?: string }> };
const VIEWS = [{ key: "overview", label: "Overview" }, { key: "members", label: "Members" }, { key: "launch", label: "Launch" }, { key: "automations", label: "Automations" }];

export async function generateMetadata({ params }: Props) {
  const [tenantId, { slug }] = await Promise.all([currentTenantId(), params]);
  const c = await db.campaign.findFirst({ where: { tenantId, slug }, select: { name: true } });
  return { title: c?.name ?? "Campaign" };
}

export default async function CampaignPage({ params, searchParams }: Props) {
  const tenantId = await currentTenantId();
  const { slug } = await params;
  const { tab: rawTab, m: rawMember } = await searchParams;
  const { userId } = await getActor(tenantId);
  if (userId == null) notFound(); // the (app) layout already refuses; keeps the type narrow
  const d = await campaignPage(tenantId, slug, userId);
  if (!d) notFound();
  const c = d.campaign;
  const contentOnly = isContentOnly(c.kind);
  const ymd = (v: Date | null) => (v ? v.toISOString().slice(0, 10) : null);
  const tab = !contentOnly && VIEWS.some((v) => v.key === rawTab) ? rawTab! : "overview";
  const brief = (c.brief ?? {}) as Record<string, unknown>;
  const aud = audienceOf(c.audience);
  const route = aud.route;
  const prospectEmail = isProspectEmail({ kind: c.kind, audienceSource: aud.source, steps: c.steps });
  const mb = mailboxConfig();
  const mailbox = { on: mb != null, user: mb?.user ?? null, dailyCap: mb?.dailyCap ?? null }; // never pass mb.pass to a client component

  const open = c.status !== "stopped" && c.status !== "done";

  return (
    <>
      <PageHeader at="/campaigns" record={c.name} facts={<><CampaignState status={c.status} /><span>{kindLabel(c.kind)}</span>{d.owner && <span>{d.owner}</span>}</>} />
      <Sheet>
        {!contentOnly && <FilterRow label="Campaign" current={tab} views={VIEWS.map((v) => ({ ...v, href: `/campaigns/${slug}?tab=${v.key}` }))} />}

        {tab === "launch" && (
          <LaunchPanel isAron={d.isAron} d={{
            slug: c.slug, status: c.status, dailyCap: c.dailyCap, startsOn: ymd(c.startsOn), endsOn: ymd(c.endsOn),
            outboundAutomations: c.outboundAutomations, scheduledSending: c.scheduledSending, previewHash: d.previewHash, approvedAt: c.approvedAt ? c.approvedAt.toISOString() : null,
            steps: c.steps, assets: d.assets, members: d.members, variants: d.variants, route, prospectEmail,
          }}>
            <EmailCheck slug={c.slug} c={await campaignEmailCheck(tenantId, c.id, c.senderUserId)} campaignId={c.id} senderUserId={c.senderUserId} senders={await listSenders()}
              route={route} prospectEmail={prospectEmail} mailbox={mailbox} queued={d.members.queued ?? 0} status={c.status} />
          </LaunchPanel>
        )}
        {tab === "automations" && <div className={s.alone}>{await automationsTab(c.id, c.outboundAutomations)}</div>}
        {tab === "members" && <>
          <MemberList slug={c.slug} rows={await memberRows(tenantId, c.id)} openId={Number(rawMember) > 0 ? Number(rawMember) : null} />
          <div className={s.below}>
            <MemberLoad slug={c.slug} status={c.status} canOperate={d.canOperate} closed={!open} batches={d.batches.map((b) => ({ ...b, createdAt: b.createdAt ? b.createdAt.toISOString() : null }))} />
          </div>
        </>}
        {tab === "overview" && (
          <Columns label="Specify with AI" side={
            <SpecifyPanel slug={c.slug} proposal={d.proposal as Proposal | null} assets={d.assets} editable={open} canAdoptSteps={c.status === "draft" && !contentOnly}
              missing={missingForSpec({ kind: c.kind, brief: c.brief, steps: c.steps })} openRequest={d.openSpecRequest} canRequest={c.status === "draft" || c.status === "paused"} />
          }>
            {d.stats && !contentOnly && c.status !== "draft" && <Progress stats={d.stats} revenue={d.revenue ?? undefined} />}
            {Boolean(brief.offer || brief.audience) && (
              <Section title="Brief">
                <Facts>
                  <Fact label="Offer">{typeof brief.offer === "string" && <span className={f.pre}>{brief.offer}</span>}</Fact>
                  <Fact label="For whom">{typeof brief.audience === "string" && <span className={f.pre}>{brief.audience}</span>}</Fact>
                </Facts>
              </Section>
            )}
            {contentOnly ? (
              <Section title="Content" count={d.metrics.length || undefined} link={{ href: "/marketing", label: "Marketing" }}>
                {d.metrics.length === 0 ? <p className={f.hint}>No content in this campaign.</p> : (
                  <ul className={f.lines}>
                    {d.metrics.map((m) => {
                      const a = d.assets.find((x) => x.id === m.id);
                      return <ContentNumbers key={m.id} {...m} status={a?.status} state={a ? assetStateLabel(a.status) : null} />;
                    })}
                  </ul>
                )}
                {c.kind == null && <p className={f.hint}>An older campaign: its settings are on the <Link href={`/marketing/campaigns/${c.id}`} className={f.link}>marketing campaign page</Link>.</p>}
              </Section>
            ) : (
              <>
                <AudiencePanel slug={c.slug} status={c.status} source={aud.source} stages={aud.stages} canOperate={d.canOperate}
                  hasEmailStep={c.steps.some((x) => x.channel === "email")} leadStatuses={(await getLeadStatuses(tenantId)).map((x) => ({ key: x.key, label: en(x.label) }))} />
                <StepsSection slug={c.slug} kind={c.kind as CampaignKind} status={c.status} steps={c.steps} assets={d.assets} emailFirst={aud.source === "prospect_list"} />
              </>
            )}
          </Columns>
        )}
      </Sheet>
    </>
  );
}

/** Rules scoped to this campaign (trigger_config.campaignId), item 5. Loaded only on the open tab. */
async function automationsTab(campaignId: number, outbound: boolean) {
  const tenantId = await currentTenantId();
  const [rules, leadStatuses, users] = await Promise.all([
    db.automationRule.findMany({
      where: { tenantId, triggerType: { in: [...CAMPAIGN_TRIGGERS] }, triggerConfig: { path: ["campaignId"], equals: campaignId } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, isActive: true, triggerType: true, actionType: true, triggerConfig: true, actionConfig: true, lastRunAt: true },
    }),
    getLeadStatuses(tenantId),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <SettingsGate><CampaignAutomations campaignId={campaignId} outbound={outbound} users={users}
      leadStatuses={leadStatuses.map((x) => ({ key: x.key, label: en(x.label) }))}
      rules={rules.map((r) => ({ ...r, triggerConfig: r.triggerConfig as Record<string, unknown> | null, actionConfig: r.actionConfig as Record<string, unknown>, lastRunAt: r.lastRunAt ? r.lastRunAt.toISOString() : null }))} /></SettingsGate>
  );
}
