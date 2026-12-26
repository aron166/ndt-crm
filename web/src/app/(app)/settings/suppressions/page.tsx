import { db } from "@/lib/db";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { SuppressionForm } from "./SuppressionForm";
import { currentTenantId } from "@/lib/access/current";

export const metadata = { title: "Suppression list: Helm CRM" };
export const dynamic = "force-dynamic";

const day = (d: Date) => d.toISOString().slice(0, 10);

export default async function SuppressionsPage() {
  const tenantId = await currentTenantId();
  const rows = await db.suppression.findMany({
    where: { tenantId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  return (
    <>
      <PageHeader at="/settings/suppressions" />
      <Sheet pad>
      <div className={s.stack}>
      <p className={k.muted}>People who asked not to be contacted. Every send and target list leaves them out. Entries can only be added.</p>
      <section className={k.card}>
        <SuppressionForm />
      </section>
      <section className={k.card}>
        {rows.length === 0 ? (
          <div className={k.muted}>Nobody on the suppression list yet.</div>
        ) : (
          <div className={k.tableWrap}>
            <table className={k.table}>
              <thead>
                <tr>
                  <th>Email address or domain</th>
                  <th>Request date</th>
                  <th>Channel</th>
                  <th>Source</th>
                  <th>Note</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.email ?? `@${r.domain}`}</td>
                    <td>{day(r.requestedAt)}</td>
                    <td>{r.channel ?? ""}</td>
                    <td>{r.source ?? ""}</td>
                    <td>{r.note ?? ""}</td>
                    <td>{day(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>
      </Sheet>
    </>
  );
}
