"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveContentApprovals } from "@/app/actions/content";
import f from "@/components/frame/form.module.css";
import { CATEGORY_LABEL, UI } from "@/lib/content/labels";
import { CONTENT_CATEGORIES } from "@/lib/content/types";

export interface Approvals { default: number; byCategory: Record<string, number> }

/** How many reviewers each type of content needs. */
export function ApprovalRules({ value, onChange }: { value: Approvals; onChange: (v: Approvals) => void }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ error?: string } | null>(null);

  async function save() {
    setSaving(true);
    const res = await saveContentApprovals({ byCategory: Object.fromEntries(CONTENT_CATEGORIES.map((c) => [c, value.byCategory[c] ?? value.default])) });
    setSaving(false);
    setResult(res.ok ? {} : { error: res.error });
    if (res.ok) router.refresh();
  }

  return (
    <fieldset className={f.field}>
      <legend className={f.label}>{UI.approvalsSettings}</legend>
      <p className={f.hint}>{UI.approvalsWarning}</p>
      <div>
        {CONTENT_CATEGORIES.map((c) => (
          <label key={c} className={f.line}>
            <span>{CATEGORY_LABEL[c]}</span>
            <select className="input-ds" style={{ width: "auto" }} value={value.byCategory[c] ?? value.default} onChange={(e) => { setResult(null); onChange({ ...value, byCategory: { ...value.byCategory, [c]: Number(e.target.value) } }); }}>
              <option value={1}>{UI.approvalsOne}</option>
              <option value={2}>{UI.approvalsTwo}</option>
            </select>
          </label>
        ))}
      </div>
      <div className={f.actions}>
        <button type="button" className="btn" disabled={saving} onClick={save}>{UI.saveApprovals}</button>
        {result && <span className={result.error ? f.error : f.ok} role="status">{result.error ?? "Saved."}</span>}
      </div>
    </fieldset>
  );
}
