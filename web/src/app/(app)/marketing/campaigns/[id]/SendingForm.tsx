"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setCampaignOutreach } from "@/app/actions/campaigns";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** Who the emails are from and which wave is on. Each saves by itself. */
export function SendingForm({ id, senders, sender, wave }: { id: number; senders: { id: number; name: string }[]; sender: number | null; wave: number | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));
  function save(input: { senderUserId?: number | null; currentWave?: number | null }) {
    setError(null);
    run(async () => {
      const res = await setCampaignOutreach(id, input);
      if (res?.error) return setError(res.error);
      router.refresh();
    });
  }
  return (
    <div className={f.form}>
      <Field label="Sender">
        <select className="input-ds" value={sender ?? ""} disabled={busy} onChange={(e) => save({ senderUserId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">No sender yet</option>
          {senders.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <Field label="Wave">
        <input className="input-ds" type="number" min={1} max={52} defaultValue={wave ?? ""} disabled={busy}
          // Leaving the field fires whether or not anything changed: only a new number is saved.
          onBlur={(e) => { const next = e.target.value ? Number(e.target.value) : null; if (next !== wave) save({ currentWave: next }); }} />
      </Field>
      {error && <p className={f.error} role="alert">{error}</p>}
    </div>
  );
}
