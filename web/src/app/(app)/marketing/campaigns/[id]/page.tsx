import Link from "next/link";
import { notFound } from "next/navigation";
import { listSenders } from "@/app/actions/outreach-campaigns";
import { getSavedViews } from "@/app/actions/saved-views";
import { PipelineStatusBadge } from "@/components/PipelineStatusBadge";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { db } from "@/lib/db";
import { AUDIENCE_PREVIEW_LIMIT } from "@/lib/marketing/audience";
import { audienceWhere, countAudience, listAudience } from "@/lib/marketing/audience-query";
import { CHANNEL_LABELS, STATUS_LABELS, type ContentChannel, type ContentStatus } from "@/lib/marketing/types";
import { shortDate } from "@/lib/short-date";
import { ArchiveCampaign } from "./ArchiveCampaign";
import { EditCampaign } from "./EditCampaign";
import { ExportCsv } from "./ExportCsv";
import { SegmentPick } from "./SegmentPick";
import { SendingForm } from "./SendingForm";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };
type Company = Awaited<ReturnType<typeof listAudience>>[number] & { n: number };
type Item = { id: number; title: string; channel: string; status: string; updatedAt: Date };

const COMPANIES: Col<Company>[] = [
  { key: "vat", label: "Tax number", width: 140, num: true, drop: 3, cell: (c) => c.vatNumber },
  { key: "status", label: "Status", width: 150, phone: "state", cell: (c) => <PipelineStatusBadge status={c.pipelineStatus} /> },
];
const CONTENT: Col<Item>[] = [
  { key: "status", label: "Status", width: 170, phone: "state", cell: (i) => STATUS_LABELS[i.status as ContentStatus] ?? i.status },
  { key: "changed", label: "Changed", width: 100, num: true, drop: 3, cell: (i) => shortDate(i.updatedAt, new Date()) },
];

export async function generateMetadata({ params }: Props) {
  const [tenantId, { id }] = await Promise.all([currentTenantId(), params]);
  const c = /^\d+$/.test(id) ? await db.campaign.findFirst({ where: { id: Number(id), tenantId }, select: { name: true } }) : null;
  return { title: c?.name ?? "Campaign" };
}

/** A campaign whose audience is a saved list of companies. */
export default async function SegmentCampaignPage({ params }: Props) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [campaign, senders, views] = await Promise.all([
    db.campaign.findFirst({
      where: { id: Number(id), tenantId },
      include: {
        audienceView: { select: { id: true, name: true, filters: true } },
        contentItems: { orderBy: { updatedAt: "desc" }, select: { id: true, title: true, channel: true, status: true, updatedAt: true } },
      },
    }),
    listSenders(),
    getSavedViews("company"),
  ]);
  if (!campaign) notFound();

  const segment = campaign.audienceView;
  const where = segment && (await audienceWhere(segment.filters, tenantId));
  const [count, preview] = where ? await Promise.all([countAudience(where), listAudience(where, AUDIENCE_PREVIEW_LIMIT)]) : [0, []];
  return (
    <>
      <PageHeader at="/campaigns" record={campaign.name} back="/campaigns?type=marketing" facts={campaign.isArchived ? "Archived" : undefined}
        quiet={<><EditCampaign id={campaign.id} name={campaign.name} description={campaign.description} /><ArchiveCampaign id={campaign.id} archived={campaign.isArchived} /></>} />
      <Sheet>
        <Columns label="Sending" side={
          <Section title="Sending" link={campaign.slug ? { href: `/campaigns?type=outreach&campaign=${encodeURIComponent(campaign.slug)}`, label: "What was sent" } : undefined}>
            <SendingForm id={campaign.id} senders={senders} sender={campaign.senderUserId} wave={campaign.currentWave} />
          </Section>
        }>
          {campaign.description && <Section title="About"><p className={f.text}>{campaign.description}</p></Section>}
          <Section title="Companies" count={segment ? count.toLocaleString("en-GB") : undefined}
            action={segment && count > 0 && <ExportCsv id={campaign.id} />}>
            <div className={f.form}>
              <SegmentPick id={campaign.id} current={segment?.id ?? null} views={views.map((v) => ({ id: v.id, name: v.name }))} />
            </div>
            {segment && (
              <div className={f.flush}>
                <Table label="Companies" rows={preview.map((c, n) => ({ ...c, n }))} cols={COMPANIES} rowKey={(c) => c.n} nameLabel="Company" name={(c) => c.name} about={(c) => [c.city, c.county].filter(Boolean).join(", ")} empty="This segment matches no companies." />
              </div>
            )}
            {count > preview.length && <p className={f.hint}>The first {preview.length} of {count.toLocaleString("en-GB")}. All of them are in the CSV.</p>}
          </Section>
          <Section title="Content" count={campaign.contentItems.length || undefined}>
            {campaign.contentItems.length === 0 ? <p className={f.hint}>No content for this campaign yet.</p> : (
              <div className={f.flush}><Table label="Content" rows={campaign.contentItems} cols={CONTENT} rowKey={(i) => i.id} nameLabel="Content" name={(i) => i.title} about={(i) => CHANNEL_LABELS[i.channel as ContentChannel] ?? i.channel} href={(i) => `/marketing/${i.id}`} /></div>
            )}
            {campaign.contentItems.length === 0 && <Link href="/marketing" className={f.link}>All content</Link>}
          </Section>
        </Columns>
      </Sheet>
    </>
  );
}
