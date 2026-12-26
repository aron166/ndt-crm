// Campaigns: one hub for marketing and sales campaigns (mockup A, Áron 2026-11-11).
import Link from "next/link";
import { Plus } from "lucide-react";
import { getCampaignStats, getCampaignStepTemplates, listCampaignKeys, listSenders } from "@/app/actions/outreach-campaigns";
import { Empty } from "@/components/frame/Empty";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { hubList, type HubRow } from "@/lib/campaigns/hub";
import { CREATE_KINDS, filterByType, isContentOnly, kindLabel, kindViews, type KindView } from "@/lib/campaigns/labels";
import { CampaignState } from "./CampaignState";
import { NewSegmentCampaign } from "./NewSegmentCampaign";
import { SegmentCampaigns } from "./SegmentCampaigns";
import { Sending } from "./Sending";
import { SendingFilters } from "./SendingFilters";

export const metadata = { title: "Campaigns" };
export const dynamic = "force-dynamic";

const TYPES: string[] = [...CREATE_KINDS.map((c) => c.kind), "marketing", "outreach"];
const intOrNull = (v: string | undefined) => {
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) ? n : null;
};
const number = (n: number | null) => <span className={n ? undefined : f.muted}>{n ?? "-"}</span>;
const COLS: Col<HubRow>[] = [
  { key: "status", label: "Status", width: 130, phone: "state", cell: (r) => <CampaignState status={r.status} /> },
  { key: "audience", label: "Members", width: 100, num: true, drop: 2, cell: (r) => number(isContentOnly(r.kind) ? null : r.audience) },
  { key: "today", label: "Due today", width: 100, num: true, drop: 3, cell: (r) => number(r.today) },
  { key: "leads", label: "Sales this week", width: 130, num: true, cell: (r) => number(r.leadsThisWeek) },
  { key: "owner", label: "Owner", width: 170, drop: 1, cell: (r) => r.owner ?? "" },
];

const phoneLine = (r: HubRow) => [kindLabel(r.kind), !isContentOnly(r.kind) && r.audience != null && `${r.audience} members`].filter(Boolean).join(", ");

type Search = { type?: string; campaign?: string; sender?: string; wave?: string };

export default async function CampaignsHubPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const type = TYPES.includes(sp.type ?? "") ? sp.type! : "all";
  const { rows, summary } = await hubList(await currentTenantId());
  const shown = filterByType(rows, type);
  return (
    <>
      <PageHeader at="/campaigns"
        facts={<>
          {summary.running > 0 && <span>{summary.running} running</span>}
          {summary.awaiting > 0 && <span>{summary.awaiting} to approve</span>}
          {summary.assetsInReview > 0 && <Link href="/marketing" className={f.link}>{summary.assetsInReview} content to review</Link>}
        </>}
        quiet={type === "marketing" && <NewSegmentCampaign senders={await listSenders()} />}
        main={<Link href="/campaigns/new" className="btn primary"><Plus aria-hidden />New campaign</Link>} />
      <Sheet>
        {type === "outreach" ? <SendingView views={kindViews(rows, type)} sp={sp} /> : <>
          {(rows.length > 0 || type !== "all") && <FilterRow label="Type" views={kindViews(rows, type)} current={type} />}
          {type === "marketing" ? <SegmentCampaigns /> : (
            <Table label="Campaigns" rows={shown} cols={COLS} rowKey={(r) => r.id} nameLabel="Campaign" name={(r) => r.name} about={(r) => (type === "all" ? kindLabel(r.kind) : null)} phone={phoneLine} href={(r) => `/campaigns/${r.slug}`}
              empty={<Empty action={<Link href="/campaigns/new" className="btn"><Plus aria-hidden />New campaign</Link>}>{type === "all" ? "No campaigns yet." : "No campaigns of this type."}</Empty>} />
          )}
        </>}
      </Sheet>
    </>
  );
}

/** Sends, replies and step templates of one campaign. */
async function SendingView({ views, sp }: { views: KindView[]; sp: Search }) {
  const [campaigns, senders] = await Promise.all([listCampaignKeys(), listSenders()]);
  const campaign = sp.campaign || campaigns[0];
  if (!campaign) return <><FilterRow label="Type" views={views} current="outreach" /><Empty>Nothing was sent yet.</Empty></>;
  const sender = intOrNull(sp.sender), wave = intOrNull(sp.wave);
  const [result, steps] = await Promise.all([getCampaignStats({ campaign, senderUserId: sender, wave }), getCampaignStepTemplates(campaign)]);
  const stats = result && !("ok" in result) ? result : null;
  return (
    <>
      <FilterRow label="Type" views={views} current="outreach" active={[sender, wave].filter((x) => x != null).length}
        filters={<SendingFilters campaigns={campaigns} campaign={campaign} senders={senders} sender={sender} waves={stats?.waves ?? []} wave={wave} />} />
      <Sending stats={stats} steps={steps} />
    </>
  );
}
