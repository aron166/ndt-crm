import { getActor } from "@/lib/actor";
import { getDecisionQueue } from "@/lib/content/queries";
import { getContentReviewers } from "@/lib/content/reviewers";
import { UI } from "@/lib/content/labels";
import { MarketingHeader } from "../MarketingTabs";
import k from "@/components/astryx/page.module.css";
import s from "../marketing.module.css";
import { DecisionsClient } from "./DecisionsClient";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { currentTenantId } from "@/lib/access/current";

export const dynamic = "force-dynamic";

export default async function DecisionsPage() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  // setCheckState requires a reviewer, so a non-reviewer must not see the
  // answer box — every submit would 403 (Vanda F5).
  const reviewers = userId == null ? [] : await getContentReviewers(tenantId);

  if (userId == null || !reviewers.includes(userId)) {
    return (
      <div className="mount">
        <MarketingHeader active="decisions" title={UI.decisionsTitle} help={<>{UI.decisionsLead}<br />{UI.pipeline.join(" → ")}</>} />
        <div className={`${k.empty} ${s.emptyC}`}>{UI.notReviewer}</div>
      </div>
    );
  }

  const queue = await getDecisionQueue(tenantId);

  return (
    <div className="mount">
      <RefreshOnFocus />
      <MarketingHeader active="decisions" title={UI.decisionsTitle} help={<>{UI.decisionsLead}<br />{UI.pipeline.join(" → ")}</>} />
      <DecisionsClient queue={queue} />
    </div>
  );
}
