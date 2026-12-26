import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { currentTenantId } from "@/lib/access/current";
import { visitLabelHu } from "@/lib/leads/next-move";
import { fullName } from "@/lib/utils";
import { factsOf, loadWork } from "@/lib/work/read";
import { SignOffForm } from "./SignOffForm";

export const metadata: Metadata = { title: "Helyszíni átvétel" };

/** The sheet the customer reads and signs on the spot: this page is in their language. */
export default async function SignOffPage({ params }: { params: Promise<{ id: string }> }) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const work = await loadWork(tenantId, Number(id));
  if (!work) notFound();
  // Signed: the page stays and says so to the customer.
  const paper = work.doneAt ? work.documents.findLast((d) => d.kind === "completion") : undefined;
  if ((work.doneAt && !paper) || work.cancelledAt) redirect(`/work/${work.id}`);
  const { visitAt } = factsOf(work, new Date());
  const order = work.documents.findLast((d) => d.kind === "order");
  const contactName = work.person ? fullName(work.person.firstName, work.person.lastName) : "";

  return (
    <>
      {/* PROPOSAL copy */}
      <PageHeader at="/work" record="Helyszíni átvétel" back={`/work/${work.id}`} />
      <Sheet pad narrow>
        <p style={{ fontSize: 18, margin: "0 0 4px" }}>{[work.company?.name, contactName].filter(Boolean).join(", ") || "-"}</p>
        {/* PROPOSAL copy */}
        <p style={{ fontSize: 16, color: "var(--ui-text-muted)", margin: "0 0 24px" }}>
          Megrendelő: {order?.number ?? "nincs"}{visitAt && `, időpont: ${visitLabelHu({ id: 0, at: visitAt.getTime() })}`}
        </p>
        <SignOffForm workId={work.id} leadId={work.leadId} signed={paper && { id: paper.id, number: paper.number }} />
      </Sheet>
    </>
  );
}
