"use client";
// Sender: which user's name and phone the campaign's e-mails carry. Same action as the old
// /marketing/campaigns/<id> picker (setCampaignOutreach); the profile itself lives in /settings/profile.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setCampaignOutreach } from "@/app/actions/campaigns";
import { saveSenderPhone } from "@/app/actions/sender-profile";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import s from "../campaigns.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function SenderPicker({ campaignId, senderUserId, senders, phone }: {
  campaignId: number; senderUserId: number | null; senders: { id: number; name: string }[]; phone: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));
  const [value, setValue] = useState(phone ?? "");
  function pick(v: string) {
    setError(null);
    start(async () => {
      const res = await setCampaignOutreach(campaignId, { senderUserId: v ? Number(v) : null });
      if (res?.error) setError(res.error);
      else router.refresh();
    });
  }
  function savePhone(e: React.FormEvent) {
    e.preventDefault();
    if (senderUserId == null) return;
    setError(null);
    start(async () => {
      const res = await saveSenderPhone({ userId: senderUserId, phone: value });
      if (res?.error) setError(res.error);
      else router.refresh();
    });
  }
  return (
    <>
      <Field label="Sender" hint={senderUserId == null ? <>Without a sender the name and phone stay empty. Add your own details on the <Link href="/settings/profile" className={f.link}>Sender</Link> page.</> : undefined}>
        <select className="input-ds" value={senderUserId ?? ""} onChange={(e) => pick(e.target.value)} disabled={pending}>
          <option value="">No sender yet</option>
          {senders.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </Field>
      {senderUserId != null && (
        <form onSubmit={savePhone} className={s.inline}>
          <Field label="Sender's phone number"><input className="input-ds" value={value} onChange={(e) => setValue(e.target.value)} placeholder="+36 30 123 4567" inputMode="tel" disabled={pending} /></Field>
          <button type="submit" className="btn" disabled={pending}>Save</button>
        </form>
      )}
      {error && <p className={`${f.error} ${f.wide}`} role="alert">{error}</p>}
    </>
  );
}
