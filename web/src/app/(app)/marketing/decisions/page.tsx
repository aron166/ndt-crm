import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import f from "@/components/frame/form.module.css";
import { currentTenantId } from "@/lib/access/current";
import { getActor } from "@/lib/actor";
import { UI } from "@/lib/content/labels";
import { getDecisionQueue } from "@/lib/content/queries";
import { getContentReviewers } from "@/lib/content/reviewers";
import { Question } from "./Question";

export const metadata = { title: "Decisions" };
export const dynamic = "force-dynamic";

export default async function DecisionsPage() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  // Only a reviewer can answer: for anyone else every answer would be refused.
  const reviewers = userId == null ? [] : await getContentReviewers(tenantId);
  if (userId == null || !reviewers.includes(userId)) return <><PageHeader at="/marketing/decisions" /><Sheet><p className={f.note}>Only reviewers answer these questions. Reviewers are set on Content.</p></Sheet></>;

  const queue = await getDecisionQueue(tenantId);
  const groups = [{ title: UI.decisionsGroupAron, rows: queue.aron }, { title: UI.decisionsGroupPeter, rows: queue.peter }, { title: UI.decisionsGroupEither, rows: queue.either }].filter((g) => g.rows.length > 0);
  return (
    <>
      <RefreshOnFocus />
      <PageHeader at="/marketing/decisions" />
      <Sheet pad>
        {queue.total === 0 && <p className={f.hint}>{UI.decisionsEmpty}</p>}
        {queue.truncated && <p className={f.hint}>{UI.decisionsTruncated}</p>}
        {groups.map((g) => (
          <Section key={g.title} title={g.title} count={g.rows.length}>
            <ul className={f.lines}>{g.rows.map((row) => <Question key={row.checkId} row={row} />)}</ul>
          </Section>
        ))}
      </Sheet>
    </>
  );
}
