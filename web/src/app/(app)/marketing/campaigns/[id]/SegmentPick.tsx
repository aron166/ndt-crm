"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setCampaignAudience } from "@/app/actions/campaigns";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** The saved list of companies this campaign writes to. */
export function SegmentPick({ id, current, views }: { id: number; current: number | null; views: { id: number; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));
  const pick = (viewId: number | null) => run(async () => {
    const res = await setCampaignAudience(id, viewId);
    setError(res?.error ?? null);
    if (!res?.error) router.refresh();
  });
  // Without a segment every company we may contact is a target: said here, where it is decided who gets an email.
  const hint = current !== null ? "Drafts are made only for these companies."
    : <>Until a segment is set, every contactable company is a target.{views.length === 0 && <> Filter <Link href="/companies" className={f.link}>Companies</Link> and save the view to pick it here.</>}</>;
  return (
    <>
      <Field label="Segment" hint={hint}>
        <select className="input-ds" value={current ?? ""} disabled={busy} onChange={(e) => pick(e.target.value ? Number(e.target.value) : null)}>
          <option value="">No segment</option>
          {views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </Field>
      {error && <p className={f.error} role="alert">{error}</p>}
    </>
  );
}
