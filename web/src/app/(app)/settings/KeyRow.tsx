"use client";

import { useState } from "react";
import { revokeAppApiKey, updateAppApiKeyScopes, type AppKeyRow } from "@/app/actions/app-keys";
import f from "@/components/frame/form.module.css";
import type { AppKeyScope } from "@/lib/app-key-auth";
import { SCOPE_INFO } from "@/lib/app-key-scopes";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import { formatRelativeTime } from "@/lib/utils";
import { ScopePicker } from "./ScopePicker";
import s from "./settings.module.css";

const day = (at: Date | string) => new Date(at).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" });

export function KeyRow({ appKey }: { appKey: AppKeyRow }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [draft, setDraft] = useState<AppKeyScope[]>([]);
  const [error, setError] = useState("");
  const [pending, start] = useBusy(() => setError(NOT_SAVED));

  function run(work: () => Promise<{ error?: string } | undefined>, done: () => void) {
    start(async () => {
      const res = await work();
      if (res?.error) setError(res.error);
      else done();
    });
  }
  const may = appKey.scopes ? appKey.scopes.map((sc) => SCOPE_INFO[sc]?.label ?? sc).join(", ") : "Old key: old routes only";

  return (
    <li className={s.key}>
      <div className={s.keyHead}>
        <span className={s.keyName}><strong>{appKey.appSlug}</strong> <span className={f.muted}>{appKey.label}</span></span>
        <span className={s.buttons}>
          <span className={s.state} data-on={appKey.isActive || undefined}>{appKey.isActive ? "Active" : "Revoked"}</span>
          {appKey.isActive && !editing && !confirming && <>
            {appKey.scopes !== null && <button type="button" className="btn sm" aria-label={`Permissions of ${appKey.appSlug}`} onClick={() => { setDraft(appKey.scopes ?? []); setError(""); setEditing(true); }}>Permissions</button>}
            <button type="button" className="btn sm" aria-label={`Revoke ${appKey.appSlug}`} onClick={() => { setConfirming(true); setError(""); }}>Revoke</button>
          </>}
        </span>
      </div>
      <p className={f.hint}>{may}</p>
      <p className={f.hint}>Created {day(appKey.createdAt)}, {appKey.lastUsedAt ? `last used ${formatRelativeTime(appKey.lastUsedAt)}` : "never used"}</p>
      {editing && <ScopePicker value={draft} onChange={setDraft} disabled={pending} />}
      {error && <p className={f.error} role="alert">{error}</p>}
      {editing && (
        <div className={f.actions}>
          <button type="button" className="btn primary" disabled={pending || draft.length === 0} onClick={() => run(() => updateAppApiKeyScopes(appKey.id, draft), () => setEditing(false))}>Save</button>
          <button type="button" className="btn" disabled={pending} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
        </div>
      )}
      {confirming && (
        <div className={f.actions}>
          <span>Revoke this key? The app stops working at once.</span>
          <button type="button" className="btn primary" disabled={pending} onClick={() => run(() => revokeAppApiKey(appKey.id), () => setConfirming(false))}>Yes, revoke</button>
          <button type="button" className="btn" disabled={pending} onClick={() => { setConfirming(false); setError(""); }}>Cancel</button>
        </div>
      )}
    </li>
  );
}
