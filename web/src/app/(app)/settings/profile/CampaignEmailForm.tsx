"use client";

import { useState } from "react";
import { saveOutreachSettings } from "@/app/actions/sender-profile";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { useBusy } from "@/lib/use-busy";

/** What every campaign email of the business carries. */
export function CampaignEmailForm({ replyTo: r0, footer: f0 }: { replyTo: string; footer: string }) {
  const [replyTo, setReplyTo] = useState(r0);
  const [footer, setFooter] = useState(f0);
  const [msg, setMsg] = useState<{ error?: string; saved?: true } | null>(null);
  const [pending, start] = useBusy();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveOutreachSettings({ replyTo, footer });
      setMsg(res.ok ? { saved: true } : { error: res.error });
    });
  }

  return (
    <form onSubmit={submit} className={s.form}>
      <div>
        <label className={s.label} htmlFor="ce-reply">Reply-to address</label>
        <input id="ce-reply" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} className={s.field} />
        <p className={k.muted}>Replies arrive here. Leave it empty if not needed.</p>
      </div>
      <div>
        <label className={s.label} htmlFor="ce-footer">Footer (unsubscribe and legal notice)</label>
        <textarea id="ce-footer" rows={3} value={footer} onChange={(e) => setFooter(e.target.value)} className={s.field} />
        <p className={k.muted}>It stands at the end of every campaign email. Without it no campaign email goes out.</p>
      </div>
      {msg?.error && <p className={k.error} role="alert">{msg.error}</p>}
      {msg?.saved && <p className={k.muted} role="status">Saved.</p>}
      <div className={s.footer}>
        <button type="submit" disabled={pending} className={`${k.btn} ${k.btnPrimary}`}>{pending ? "Saving..." : "Save"}</button>
      </div>
    </form>
  );
}
