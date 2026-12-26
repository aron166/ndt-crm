"use client";

import { useState } from "react";
import { Facts } from "@/components/frame/Facts";
import { Fact } from "@/components/frame/Fact";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { UI, VERDICT_ACTION, VERDICT_LABEL } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import type { Verdict } from "@/lib/content/types";
import type { Version } from "./parts";
import { SendBack } from "./SendBack";
import s from "./review.module.css";

/** Who said what about the newest version, what still stands in the way, and sending it back. Approving is the main button of the page. */
export function Review({ data, current, canReview, mine, busy, error, start, onJudge, onOpen }: {
  data: ReviewPageData; current: Version | null; canReview: boolean; mine: string | null; busy: boolean; error: string | null; start: boolean;
  onJudge: (verdict: Verdict, comment?: string, reason?: string, after?: () => void) => void; onOpen: () => void;
}) {
  const { item, reviewers, approvals, checks, isReviewer } = data;
  const [asking, setAsking] = useState<"changes" | "rewrite" | null>(start && canReview ? "changes" : null);
  const ask = (v: "changes" | "rewrite") => { onOpen(); setAsking((p) => (p === v ? null : v)); };
  return (
    <Section title="Review" count={UI.approvalsCount(approvals.approved, approvals.required)}>
      {reviewers.length > 0 && (
        <Facts>
          {reviewers.map((r) => {
            const verdict = current?.reviews.find((x) => x.reviewerId === r.id)?.verdict;
            return <Fact key={r.id} label={r.name}><span className={s.verdict} data-v={verdict}>{verdict ? (VERDICT_LABEL[verdict as Verdict] ?? verdict) : UI.notYetReviewed}</span></Fact>;
          })}
        </Facts>
      )}
      {item.status === "ai_working" && <p className={s.warn}>{UI.aiBusy}</p>}
      {item.needsHumanAsset && <p className={s.warn}>{UI.needsHumanAsset}</p>}
      {reviewers.length === 0 ? <p className={s.warn}>{UI.noReviewers}</p> : !approvals.enoughReviewers && <p className={s.warn}>{UI.approvalsBlocked}</p>}
      {checks.some((c) => c.state === "open") && <p className={s.warn}>{UI.checkBlocksLive}</p>}
      {!isReviewer && reviewers.length > 0 && <p className={f.hint}>{UI.notReviewer}</p>}
      {canReview && (
        <div className={s.verdicts}>
          {(["changes", "rewrite"] as const).map((v) => <button key={v} type="button" className="btn" aria-pressed={mine === v} aria-expanded={asking === v} disabled={busy} onClick={() => ask(v)}>{VERDICT_ACTION[v]}</button>)}
        </div>
      )}
      {error && <p className={f.error} role="alert">{error}</p>}
      {/* Out of sight while an older version is open: what is written in it stays. */}
      {asking && <div hidden={!canReview}><SendBack key={asking} verdict={asking} busy={busy} onSend={(comment, reason) => onJudge(asking, comment, reason, () => setAsking(null))} onCancel={() => setAsking(null)} /></div>}
    </Section>
  );
}
