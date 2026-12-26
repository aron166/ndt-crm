"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import {
  getContentApprovals, getContentReviewerOptions, getMyDigestSetting, saveContentReviewers, setMyDigestEnabled, type ReviewerOption,
} from "@/app/actions/content";
import f from "@/components/frame/form.module.css";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UI } from "@/lib/content/labels";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import { ApprovalRules, type Approvals } from "./ApprovalRules";

/** Who approves content, how many of them a type needs, and my own morning mail. */
export function ReviewerSettings({ label = UI.reviewers }: { label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ReviewerOption[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [approvals, setApprovals] = useState<Approvals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useBusy(() => setError(NOT_SAVED)), [digestSaving, startDigest] = useBusy(() => setError(NOT_SAVED));
  const [saved, setSaved] = useState(false);
  const [digest, setDigest] = useState<{ enabled: boolean; isReviewer: boolean } | null>(null);

  async function show() {
    setOpen(true);
    setError(null);
    if (options !== null) return;
    try {
      const [opts, digestSetting, rules] = await Promise.all([getContentReviewerOptions(), getMyDigestSetting(), getContentApprovals()]);
      setOptions(opts);
      setSelected(opts.filter((o) => o.selected).map((o) => o.id));
      setApprovals(rules);
      setDigest(digestSetting);
    } catch {
      setError("Could not load. Close and try again.");
    }
  }

  function toggleDigest() {
    if (!digest || digestSaving) return;
    const enabled = !digest.enabled;
    startDigest(async () => {
      const res = await setMyDigestEnabled(enabled);
      if (res.ok) setDigest({ ...digest, enabled });
    });
  }

  function toggleReviewer(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 2 ? [prev[1], id] : [...prev, id]));
    setError(null);
    setSaved(false);
  }

  function save() {
    setError(null);
    startSave(async () => {
      const res = await saveContentReviewers(selected);
      if (!res.ok) return setError(res.error);
      setSaved(true);
      setOptions(await getContentReviewerOptions());
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" className={label === UI.reviewers ? "btn ghost" : "btn"} onClick={show}><Users aria-hidden />{label}</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{UI.reviewers}</DialogTitle></DialogHeader>
          {options === null ? <p className={error ? f.error : f.hint} role="status">{error ?? "Loading..."}</p> : (
            <>
              <fieldset className={f.field}>
                <legend className={f.label}>One or two people</legend>
                {options.length === 0 && <p className={f.hint}>Nobody has a login yet.</p>}
                {options.map((o) => <label key={o.id} className={f.check}><input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggleReviewer(o.id)} /><span>{o.name}<small>{o.email}</small></span></label>)}
              </fieldset>
              {error && <p className={f.error} role="alert">{error}</p>}
              <div className={f.actions}>
                <button type="button" className="btn primary" onClick={save} disabled={saving || selected.length < 1 || selected.length > 2}>{UI.saveReviewers}</button>
                {saved && <span className={f.ok} role="status">Saved.</span>}
              </div>
              {approvals && <ApprovalRules value={approvals} onChange={setApprovals} />}
              {digest?.isReviewer && <label className={f.check}><input type="checkbox" data-switch checked={digest.enabled} disabled={digestSaving} onChange={toggleDigest} /><span>Daily email summary<small>Weekdays at 8:00</small></span></label>}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
