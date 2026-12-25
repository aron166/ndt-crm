import { db } from "@/lib/db";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { ProposalActions } from "./ProposalsClient";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

// PROPOSAL copy, not approved

export default async function ProposalsPage() {
  const tenantId = await currentTenantId();
  const [pending, decided] = await Promise.all([
    db.dealStageProposal.findMany({ where: { tenantId, status: "pending" }, orderBy: { id: "desc" } }),
    db.dealStageProposal.findMany({ where: { tenantId, status: { not: "pending" } }, orderBy: { id: "desc" }, take: 20 }),
  ]);
  const all = [...pending, ...decided];
  const stageIds = [...new Set(all.flatMap((p) => [p.fromStageId, p.toStageId].filter((x): x is number => x != null)))];
  const [deals, stages] = await Promise.all([
    db.deal.findMany({ where: { tenantId, id: { in: all.map((p) => p.dealId) } }, select: { id: true, title: true, companyId: true } }),
    db.pipelineStage.findMany({ where: { id: { in: stageIds }, pipeline: { tenantId } }, select: { id: true, name: true } }),
  ]);
  const companies = await db.company.findMany({
    where: { tenantId, id: { in: deals.map((d) => d.companyId).filter((x): x is number => x != null) } },
    select: { id: true, name: true },
  });
  const dealById = new Map(deals.map((d) => [d.id, d]));
  const stageName = (id: number | null) => en(stages.find((s) => s.id === id)?.name) ?? "?";
  const companyName = (dealId: number) => companies.find((c) => c.id === dealById.get(dealId)?.companyId)?.name ?? "";
  const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const line = (p: (typeof all)[number]) => (
    <>
      <span className={k.strong}>{dealById.get(p.dealId)?.title ?? `Job #${p.dealId}`}</span>
      {companyName(p.dealId) && <span className={k.muted}> · {companyName(p.dealId)}</span>}
      <div>{stageName(p.fromStageId)} → {stageName(p.toStageId)}</div>
      <div className={k.muted}>{p.proposedBy} · {when(p.createdAt)}{p.reason ? ` · ${p.reason}` : ""}</div>
    </>
  );

  return (
    <div className="mount">
      <PageHeader title="Stage change suggestions" help="The automation only suggests, you move the stage: the job moves when you accept, and nothing happens when you reject." />
      {pending.length === 0 ? (
        <div className={k.empty}>No pending suggestions, so there is nothing to do.</div>
      ) : (
        pending.map((p) => (
          <div key={p.id} className={k.card} style={{ marginBottom: 12 }}>
            {line(p)}
            <ProposalActions id={p.id} />
          </div>
        ))
      )}
      {decided.length > 0 && (
        <>
          <h2 className={k.strong} style={{ marginTop: 24 }}>Earlier decisions</h2>
          {decided.map((p) => (
            <div key={p.id} className={k.cardMuted} style={{ marginBottom: 8 }}>
              {line(p)}
              <div className={k.muted}>
                {p.status === "accepted" ? "Accepted" : "Rejected"}{p.decidedAt ? ` · ${when(p.decidedAt)}` : ""}{p.decisionNote ? ` · ${p.decisionNote}` : ""}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
