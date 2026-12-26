"use client";
// Send route: how the campaign's e-mails leave (Resend, the Workspace mailbox, or a CSV export). Saves through
// updateCampaignAction; a change sends a running campaign back to approval. The mailbox prop carries no password.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { updateCampaignAction } from "@/app/actions/campaign-hub";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { ROUTE_LABELS, SEND_ROUTES, type SendRoute } from "@/lib/campaigns/send-route";
import s from "../campaigns.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function RoutePicker({ slug, route, prospectEmail, mailbox, status }: {
  slug: string; route: SendRoute; prospectEmail: boolean; status: string;
  mailbox: { on: boolean; user: string | null; dailyCap: number | null };
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));
  function pick(v: string) {
    setError(null);
    start(async () => {
      const res = await updateCampaignAction(slug, { send_route: v as SendRoute });
      if (res && "error" in res) setError(res.error);
      else router.refresh();
    });
  }
  return (
    <>
      <Field label="Send route">
        <select className="input-ds" value={route} onChange={(e) => pick(e.target.value)} disabled={pending}>
          {SEND_ROUTES.map((r) => <option key={r} value={r}>{ROUTE_LABELS[r]}</option>)}
        </select>
      </Field>
      {route === "resend" && (prospectEmail
        ? <p className={`${s.warn} ${f.wide}`}>Not for cold outreach. Pick the mailbox or an export.</p>
        : <p className={`${f.hint} ${f.wide}`}>System mail route: for leads and customers, not for cold outreach.</p>)}
      {route === "mailbox" && (mailbox.on
        ? <p className={`${f.hint} ${f.wide}`}>Emails go from the {mailbox.user} mailbox, at most {mailbox.dailyCap} a day, 1 to 3 minutes apart, plain text only.</p>
        : <p className={`${s.warn} ${f.wide}`}>The mailbox is not set up (CAMPAIGN_SMTP_HOST, CAMPAIGN_SMTP_USER, CAMPAIGN_SMTP_PASS): nothing would be sent this way now.</p>)}
      {route === "export" && <p className={`${f.hint} ${f.wide}`}>The CRM does not send this campaign: download the CSV and the cold mail tool takes it from there.</p>}
      {status !== "draft" && <p className={`${f.hint} ${f.wide}`}>After changing the route the campaign needs approval again.</p>}
      {error && <p className={`${f.error} ${f.wide}`} role="alert">{error}</p>}
    </>
  );
}
