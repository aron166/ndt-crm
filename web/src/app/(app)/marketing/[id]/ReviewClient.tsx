"use client";

import { useState, useSyncExternalStore } from "react";
import { Check } from "lucide-react";
import { archiveContent, restoreContent, submitContentReview } from "@/app/actions/content";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import f from "@/components/frame/form.module.css";
import { UI, VERDICT_ACTION } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import type { Verdict } from "@/lib/content/types";
import { STATUS_LABELS, type ContentStatus } from "@/lib/marketing/types";
import { About } from "./About";
import { Comments } from "./Comments";
import { readDraft } from "./draft";
import { Editor } from "./Editor";
import { Published } from "./Published";
import { Questions } from "./Questions";
import { Reading } from "./Reading";
import { Review } from "./Review";
import { useRun } from "./use-run";
import { Versions } from "./Versions";

/** Nothing outside this page writes a draft: there is nothing to listen to. */
const noChange = () => () => {};

/** One piece of content: the text to read, and beside it the review, the questions and the versions. */
export function ReviewClient({ data, userId, signedUrls, outreachCampaigns, sendBack }: {
  data: ReviewPageData; userId: number | null; signedUrls: Record<string, string>; outreachCampaigns: string[];
  /** Opened from the board by dragging to "Needs changes": the reason is asked at once. */
  sendBack: boolean;
}) {
  const { item, versions } = data;
  const { busy, error, setError, run } = useRun();
  /** The version picked from the list; null: the newest, or the editor while something is being written. */
  const [viewedId, setViewedId] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  // In the storage of this tab, so not known on the server; read again with every render, like the one the editor ends with.
  const draft = useSyncExternalStore(noChange, () => readDraft(item.id) !== null, () => false);
  const current = versions.find((v) => v.id === item.currentVersionId) ?? null;
  const viewed = versions.find((v) => v.id === viewedId) ?? current ?? versions[0] ?? null;
  const live = versions.find((v) => v.id === item.liveVersionId) ?? null;
  const old = viewed !== null && viewed.id !== item.currentVersionId;
  const canEdit = userId != null && item.status !== "archived";
  // A verdict is only ever given on the newest version, by a reviewer, while a person has the item.
  const canReview = data.isReviewer && item.status !== "archived" && item.status !== "ai_working" && item.currentVersionId != null && !old && !editing;
  const mine = current?.reviews.find((r) => r.reviewerId === userId)?.verdict ?? null;
  const judge = (verdict: Verdict, comment?: string, reason?: string, after?: () => void) => {
    if (viewed && canReview) run(() => submitContentReview({ versionId: viewed.id, verdict, comment, reason }), after);
  };

  return (
    <>
      <PageHeader at="/marketing" record={item.title} facts={STATUS_LABELS[item.status as ContentStatus] ?? item.status}
        main={canReview && <button type="button" className="btn primary" disabled={busy || mine === "approve"} onClick={() => judge("approve")}><Check aria-hidden />{mine === "approve" ? "You approved" : VERDICT_ACTION.approve}</button>} />
      <Sheet>
        <Columns label="Review" side={
          <>
            <Review data={data} current={current} canReview={canReview} mine={mine} busy={busy} error={error} start={sendBack} onJudge={judge} onOpen={() => setError(null)} />
            <About item={item} campaigns={outreachCampaigns} liveNumber={live && live.id !== item.currentVersionId ? live.number : null} />
            <Questions itemId={item.id} checks={data.checks} />
            <Versions item={item} versions={versions} viewedId={viewed?.id ?? null} onView={setViewedId} />
            <Comments versions={versions} />
            {canEdit && <p className={f.actions}><button type="button" className="btn" disabled={busy} onClick={() => { if (confirm(`${UI.archive}?`)) run(() => archiveContent(item.id)); }}>{UI.archive}</button></p>}
            {userId != null && item.status === "archived" && <p className={f.actions}><button type="button" className="btn" disabled={busy} onClick={() => run(() => restoreContent(item.id))}>Restore</button></p>}
          </>
        }>
          {editing && current && <Editor itemId={item.id} current={current} signedUrls={signedUrls} hidden={viewedId !== null} onDone={() => { setEditing(false); setViewedId(null); }} />}
          {viewed && !(editing && viewedId === null) && <Reading key={viewed.id} version={viewed} before={versions.find((v) => v.id === viewed.basedOnVersionId) ?? null} signedUrls={signedUrls}
            newest={old ? current : null} onNewest={() => setViewedId(null)} writing={draft} onBack={editing ? () => setViewedId(null) : undefined}
            onEdit={canEdit && !old && !editing ? () => { setViewedId(null); setEditing(true); } : undefined} />}
          {live && !item.internal && <Published item={item} text={live.body} />}
        </Columns>
      </Sheet>
    </>
  );
}
