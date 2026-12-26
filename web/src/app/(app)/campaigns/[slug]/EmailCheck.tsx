// Launch: before Áron approves, what the e-mail step would send to each open member, counted.
// Server-rendered from lib/campaigns/preview campaignEmailCheck (read only).

import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import type { EmailCheck as Check } from "@/lib/campaigns/preview";
import s from "../campaigns.module.css";
import { SenderPicker } from "./SenderPicker";
import { RoutePicker } from "./RoutePicker";
import { ExportPanel } from "./ExportPanel";
import type { SendRoute } from "@/lib/campaigns/send-route";

const COLS: Col<Check["rows"][number]>[] = [{ key: "segment", label: "Segment", width: 90, drop: 3, cell: (r) => r.segment ?? "" }];

export function EmailCheck({ slug, c, campaignId, senderUserId, senders, route, prospectEmail, mailbox, queued, status }: {
  slug: string; c: Check; campaignId: number; senderUserId: number | null; senders: { id: number; name: string }[];
  route: SendRoute; prospectEmail: boolean; mailbox: { on: boolean; user: string | null; dailyCap: number | null }; queued: number; status: string;
}) {
  if (c.emailSteps === 0) return null;
  const gaps = [
    c.unresolved > 0 && `${c.unresolved} with empty fields`, c.noAddress > 0 && `${c.noAddress} with no email address`, c.noAsset > 0 && `${c.noAsset} with no content`,
    ...c.senderGaps,
    c.notLive > 0 && `Content still proposed: ${c.notLive}. No drafts are made from it until approved.`,
    route === "resend" && !c.sender.from && "No sender (Resend integration): nothing would be sent.",
    !c.sender.footer && "No unsubscribe footer: sending is refused.",
  ].filter((g): g is string => Boolean(g));
  return (
    <Section title="Emails" count={`${c.complete} of ${c.total} members have a complete one`}>
      <div className={f.form}>
        {gaps.length > 0 && <ul className={s.blockers} aria-label="What is missing">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
        <div className={f.grid}>
          <SenderPicker key={`${senderUserId ?? "none"}:${c.sender.phone ?? ""}`} campaignId={campaignId} senderUserId={senderUserId} senders={senders} phone={c.sender.phone} />
          <RoutePicker slug={slug} route={route} prospectEmail={prospectEmail} mailbox={mailbox} status={status} />
        </div>
        {route === "export" && <ExportPanel slug={slug} queued={queued} />}
      </div>
      {c.rows.length > 0 && (
        <details className={s.fold}>
          <summary>Members with problems <span className={f.muted}>{c.rows.length}</span></summary>
          <div className={f.flush}><Table label="Members with problems" head={false} rows={c.rows} cols={COLS} rowKey={(r) => r.memberId} nameLabel="Company" name={(r) => r.company} about={(r) => r.problems.join(", ")} href={(r) => `/campaigns/${slug}?tab=members&m=${r.memberId}`} /></div>
        </details>
      )}
    </Section>
  );
}
