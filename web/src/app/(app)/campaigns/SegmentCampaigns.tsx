import { SectionHead } from "@/components/frame/SectionHead";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { db } from "@/lib/db";
import s from "./campaigns.module.css";

const read = (tenantId: number) => db.campaign.findMany({
  where: { tenantId, OR: [{ kind: null }, { kind: "content" }] },
  orderBy: [{ isArchived: "asc" }, { name: "asc" }],
  select: { id: true, name: true, description: true, isArchived: true, currentWave: true, audienceView: { select: { name: true } }, sender: { select: { name: true } }, _count: { select: { contentItems: true } } },
});
type Row = Awaited<ReturnType<typeof read>>[number];

/** The older campaigns: a company segment, a sender and a wave. */
export async function SegmentCampaigns() {
  const rows = await read(await currentTenantId());
  const cols: Col<Row>[] = [
    { key: "audience", label: "Audience", width: 200, phone: "state", cell: (r) => r.audienceView?.name ?? "" },
    { key: "sender", label: "Sender", width: 170, drop: 3, cell: (r) => r.sender?.name ?? "" },
    { key: "wave", label: "Wave", width: 80, num: true, drop: 2, cell: (r) => r.currentWave ?? "" },
    { key: "content", label: "Content", width: 90, num: true, cell: (r) => <span className={r._count.contentItems ? undefined : f.muted}>{r._count.contentItems}</span> },
  ];
  const archived = rows.filter((r) => r.isArchived);
  const table = (label: string, list: Row[], head: boolean) => (
    <Table label={label} head={head} rows={list} cols={cols} rowKey={(r) => r.id} nameLabel="Campaign" name={(r) => r.name} about={(r) => r.description} href={(r) => `/marketing/campaigns/${r.id}`}
      empty="No campaigns by segment. Make one and give it a company segment." />
  );
  return (
    <>
      {table("Campaigns by segment", rows.filter((r) => !r.isArchived), true)}
      {archived.length > 0 && <><div className={s.group}><SectionHead title="Archived" count={archived.length} /></div>{table("Archived campaigns by segment", archived, false)}</>}
    </>
  );
}
