// Launch: before Áron approves, what the e-mail step would send to each open member, counted.
// Server-rendered from lib/campaigns/preview campaignEmailCheck (read only).

import Link from "next/link";
import k from "@/components/astryx/page.module.css";
import type { EmailCheck as Check } from "@/lib/campaigns/preview";
import s from "../campaigns.module.css";
import { SenderPicker } from "./SenderPicker";
import { RoutePicker } from "./RoutePicker";
import { ExportPanel } from "./ExportPanel";
import type { SendRoute } from "@/lib/campaigns/send-route";

export function EmailCheck({ slug, c, campaignId, senderUserId, senders, route, prospectEmail, mailbox, queued, status }: {
  slug: string; c: Check; campaignId: number; senderUserId: number | null; senders: { id: number; name: string }[];
  route: SendRoute; prospectEmail: boolean; mailbox: { on: boolean; user: string | null; dailyCap: number | null }; queued: number; status: string;
}) {
  if (c.emailSteps === 0) return null;
  return (
    <section className={k.section} aria-label="Email check">
      <h2 className={k.groupTitle}>What would be sent</h2>
      <SenderPicker key={`${senderUserId ?? "none"}:${c.sender.phone ?? ""}`} campaignId={campaignId} senderUserId={senderUserId} senders={senders} phone={c.sender.phone} />
      <RoutePicker slug={slug} route={route} prospectEmail={prospectEmail} mailbox={mailbox} status={status} />
      {c.senderGaps.map((g) => <p key={g} className={s.flag}>{g}</p>)}
      <p className={k.strong} style={{ margin: 0 }}>
        {c.complete} / {c.total} members have a complete email; {c.unresolved} with empty fields; {c.noAddress} with no email address; {c.noAsset} with no content.
      </p>
      {c.notLive > 0 && <p className={s.flag}>Content still proposed: {c.notLive}. No drafts are made from it until approved.</p>}
      {route === "resend" && !c.sender.from && <p className={s.flag}>No sender (Resend integration): nothing would be sent.</p>}
      {!c.sender.footer && <p className={s.flag}>No unsubscribe footer: sending is refused.</p>}
      {c.rows.length > 0 && (
        <details>
          <summary className={k.link}>Members with problems ({c.rows.length})</summary>
          <div className={k.tableWrap}>
            <table className={k.table}>
              <thead><tr><th>Company</th><th>Segment</th><th>Problem</th></tr></thead>
              <tbody>
                {c.rows.map((r) => (
                  <tr key={r.memberId}>
                    <td><Link href={`/campaigns/${slug}?tab=members&m=${r.memberId}`} className={k.link}>{r.company}</Link></td>
                    <td>{r.segment ?? <span className={k.muted}>unknown</span>}</td>
                    <td>{r.problems.join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {route === "export" && <ExportPanel slug={slug} queued={queued} />}
    </section>
  );
}
