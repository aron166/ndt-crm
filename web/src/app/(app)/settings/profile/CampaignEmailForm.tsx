"use client";

import { useState } from "react";
import { saveOutreachSettings } from "@/app/actions/sender-profile";
import { Field } from "@/components/frame/Field";
import { FormEnd, type FormResult } from "@/components/frame/FormEnd";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** What every campaign email of the business carries. */
export function CampaignEmailForm({ replyTo: r0, footer: f0 }: { replyTo: string; footer: string }) {
  const [replyTo, setReplyTo] = useState(r0);
  const [footer, setFooter] = useState(f0);
  const [msg, setMsg] = useState<FormResult>(null);
  const [pending, start] = useBusy(() => setMsg({ error: NOT_SAVED }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveOutreachSettings({ replyTo, footer });
      setMsg(res.ok ? { saved: true } : { error: res.error });
    });
  }

  return (
    <form onSubmit={submit} className={f.form}>
      <Field label="Reply-to address" hint="Replies arrive here. Leave it empty if not needed.">
        <input type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} className="input-ds" />
      </Field>
      <Field label="Footer: unsubscribe and legal notice" hint="It stands at the end of every campaign email. Without it no campaign email goes out.">
        <textarea rows={3} value={footer} onChange={(e) => setFooter(e.target.value)} className="input-ds" />
      </Field>
      <FormEnd result={msg} pending={pending} />
    </form>
  );
}
