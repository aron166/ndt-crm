import { db } from "@/lib/db";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { ProposalActions } from "./ProposalsClient";

// PROPOSAL copy, not approved
const TENANT_ID = 1;

export default async function ProposalsPage() {
  const [pending, decided] = await Promise.all([
    db.dealStageProposal.findMany({ where: { tenantId: TENANT_ID, status: "pending" }, orderBy: { id: "desc" } }),
    db.dealStageProposal.findMany({ where: { tenantId: TENANT_ID, status: { not: "pending" } }, orderBy: { id: "desc" }, take: 20 }),
  ]);
  const all = [...pending, ...decided];
  const stageIds = [...new Set(all.flatMap((p) => [p.fromStageId, p.toStageId].filter((x): x is number => x != null)))];
  const [deals, stages] = await Promise.all([
    db.deal.findMany({ where: { tenantId: TENANT_ID, id: { in: all.map((p) => p.dealId) } }, select: { id: true, title: true, companyId: true } }),
    db.pipelineStage.findMany({ where: { id: { in: stageIds }, pipeline: { tenantId: TENANT_ID } }, select: { id: true, name: true } }),
  ]);
  const companies = await db.company.findMany({
    where: { tenantId: TENANT_ID, id: { in: deals.map((d) => d.companyId).filter((x): x is number => x != null) } },
    select: { id: true, name: true },
  });
  const dealById = new Map(deals.map((d) => [d.id, d]));
  const stageName = (id: number | null) => stages.find((s) => s.id === id)?.name ?? "?";
  const companyName = (dealId: number) => companies.find((c) => c.id === dealById.get(dealId)?.companyId)?.name ?? "";
  const when = (d: Date) => d.toLocaleString("hu-HU");
  const line = (p: (typeof all)[number]) => (
    <>
      <span className={k.strong}>{dealById.get(p.dealId)?.title ?? `Munka #${p.dealId}`}</span>
      {companyName(p.dealId) && <span className={k.muted}> · {companyName(p.dealId)}</span>}
      <div>{stageName(p.fromStageId)} → {stageName(p.toStageId)}</div>
      <div className={k.muted}>{p.proposedBy} · {when(p.createdAt)}{p.reason ? ` · ${p.reason}` : ""}</div>
    </>
  );

  return (
    <div className="mount">
      <PageHeader title="Szakaszváltási javaslatok" help="Az automatika csak javasol, pedig a szakaszt te mozgatod: elfogadás után lép a deal, elutasításnál viszont nem történik semmi." />
      {pending.length === 0 ? (
        <div className={k.empty}>Nincs függő javaslat, így most nincs teendőd.</div>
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
          <h2 className={k.strong} style={{ marginTop: 24 }}>Korábbi döntések</h2>
          {decided.map((p) => (
            <div key={p.id} className={k.cardMuted} style={{ marginBottom: 8 }}>
              {line(p)}
              <div className={k.muted}>
                {p.status === "accepted" ? "Elfogadva" : "Elutasítva"}{p.decidedAt ? ` · ${when(p.decidedAt)}` : ""}{p.decisionNote ? ` · ${p.decisionNote}` : ""}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
