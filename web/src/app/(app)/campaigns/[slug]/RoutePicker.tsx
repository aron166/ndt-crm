"use client";
// Send route: how the campaign's e-mails leave (Resend, the Workspace mailbox, or a CSV export). Saves through
// updateCampaignAction; a change sends a running campaign back to approval. The mailbox prop carries no password.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { updateCampaignAction } from "@/app/actions/campaign-hub";
import k from "@/components/astryx/page.module.css";
import { en } from "@/lib/en";
import { RESEND_PROSPECT_REFUSAL, ROUTE_LABELS, SEND_ROUTES, type SendRoute } from "@/lib/campaigns/send-route";
import s from "../campaigns.module.css";
import { useBusy } from "@/lib/use-busy";

export function RoutePicker({ slug, route, prospectEmail, mailbox, status }: {
  slug: string; route: SendRoute; prospectEmail: boolean; status: string;
  mailbox: { on: boolean; user: string | null; dailyCap: number | null };
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  function pick(v: string) {
    setError(null);
    start(async () => {
      const res = await updateCampaignAction(slug, { send_route: v as SendRoute });
      if (res && "error" in res) setError(res.error);
      else router.refresh();
    });
  }
  return (
    <div>
      <label className={s.field}>
        <span>Send route</span>
        <select className={s.input} value={route} onChange={(e) => pick(e.target.value)} disabled={pending} style={{ maxWidth: 320 }}>
          {SEND_ROUTES.map((r) => <option key={r} value={r}>{ROUTE_LABELS[r]}</option>)}
        </select>
      </label>
      {route === "resend" && (prospectEmail
        ? <p className={s.flag}>{en(RESEND_PROSPECT_REFUSAL)}</p>
        : <p className={k.muted}>System mail route: for leads and customers, not for cold outreach.</p>)}
      {route === "mailbox" && (mailbox.on
        ? <p className={k.muted}>Emails go from the {mailbox.user} mailbox, at most {mailbox.dailyCap} a day, 1 to 3 minutes apart, plain text only.</p>
        : <p className={s.flag}>The mailbox is not set up (CAMPAIGN_SMTP_HOST, CAMPAIGN_SMTP_USER, CAMPAIGN_SMTP_PASS): nothing would be sent this way now.</p>)}
      {route === "export" && <p className={k.muted}>The CRM does not send this campaign: download the CSV and the cold mail tool takes it from there.</p>}
      {status !== "draft" && <p className={k.muted}>After changing the route the campaign needs approval again.</p>}
      {error && <p className={k.error} role="alert">{error}</p>}
    </div>
  );
}
