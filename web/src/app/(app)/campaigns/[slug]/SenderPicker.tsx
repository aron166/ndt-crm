"use client";
// Sender: which user's name and phone the campaign's e-mails carry. Same action as the old
// /marketing/campaigns/<id> picker (setCampaignOutreach); the profile itself lives in /settings/profile.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setCampaignOutreach } from "@/app/actions/campaigns";
import { saveSenderPhone } from "@/app/actions/sender-profile";
import k from "@/components/astryx/page.module.css";
import s from "../campaigns.module.css";
import { useBusy } from "@/lib/use-busy";

export function SenderPicker({ campaignId, senderUserId, senders, phone }: {
  campaignId: number; senderUserId: number | null; senders: { id: number; name: string }[]; phone: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [value, setValue] = useState(phone ?? "");
  const [pending, start] = useBusy();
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
    <div>
      <label className={s.field}>
        <span>Sender</span>
        <select className={s.input} value={senderUserId ?? ""} onChange={(e) => pick(e.target.value)} disabled={pending} style={{ maxWidth: 320 }}>
          <option value="">No sender yet</option>
          {senders.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </label>
      {senderUserId != null && (
        <form onSubmit={savePhone}>
          <label className={s.field}>
            <span>Sender&apos;s phone number</span>
            <input className={s.input} value={value} onChange={(e) => setValue(e.target.value)} placeholder="+36 30 123 4567" disabled={pending} style={{ maxWidth: 320 }} />
          </label>
          <button type="submit" className={k.btn} disabled={pending}>Save</button>
        </form>
      )}
      {senderUserId == null && <p className={k.muted}>Without a sender the sender name and phone stay empty. Add your own details on the <Link href="/settings/profile" className={k.link}>Sender profile</Link> page.</p>}
      {error && <p className={k.error} role="alert">{error}</p>}
    </div>
  );
}
