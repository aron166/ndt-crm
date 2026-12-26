import { Empty } from "@/components/frame/Empty";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { db } from "@/lib/db";
import { shortDate } from "@/lib/short-date";
import { AddSuppression } from "./AddSuppression";

export const metadata = { title: "Suppression list" };
export const dynamic = "force-dynamic";

const CHANNEL: Record<string, string> = { email: "Email", phone: "Phone", linkedin: "LinkedIn", in_person: "In person" };
type Row = Awaited<ReturnType<typeof read>>[number];
const read = (tenantId: number) => db.suppression.findMany({ where: { tenantId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });

export default async function SuppressionsPage() {
  const rows = await read(await currentTenantId());
  const now = new Date();
  const cols: Col<Row>[] = [
    { key: "source", label: "Source", width: 220, drop: 2, cell: (r) => <span className={f.muted}>{r.source}</span> },
    { key: "channel", label: "Channel", width: 120, phone: "state", cell: (r) => (r.channel ? CHANNEL[r.channel] ?? r.channel : "") },
    { key: "asked", label: "Asked on", width: 120, phone: "value", cell: (r) => shortDate(r.requestedAt, now) },
    { key: "added", label: "Added", width: 120, drop: 3, cell: (r) => <span className={f.muted}>{shortDate(r.createdAt, now)}</span> },
  ];
  return (
    <>
      <PageHeader at="/settings/suppressions" main={<AddSuppression />} />
      <Sheet>
        {rows.length > 0 && <p className={f.note}>Nobody here gets an email or a call: every send and list leaves them out. An entry cannot be taken back.</p>}
        <Table label="Suppression list" rows={rows} cols={cols} rowKey={(r) => r.id} nameLabel="Address or domain" name={(r) => r.email ?? `@${r.domain}`} about={(r) => r.note}
          phone={(r) => [r.source, r.note].filter(Boolean).join(", ") || "No source"} empty={<Empty action={<AddSuppression quiet />}>Nobody is on the list. Whoever you add gets no email and no call, for good.</Empty>} />
      </Sheet>
    </>
  );
}
