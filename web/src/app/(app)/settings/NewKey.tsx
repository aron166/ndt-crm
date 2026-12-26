"use client";

import { useState } from "react";
import { createAppApiKey } from "@/app/actions/app-keys";
import { Field } from "@/components/frame/Field";
import { FormEnd } from "@/components/frame/FormEnd";
import f from "@/components/frame/form.module.css";
import type { AppKeyScope } from "@/lib/app-key-auth";
import { CORVID_PRESET } from "@/lib/app-key-scopes";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import { CopyLine } from "./CopyLine";
import { ScopePicker } from "./ScopePicker";

/** The form of a new key; after it the key itself, once. */
export function NewKey({ onClose }: { onClose: () => void }) {
  const [slug, setSlug] = useState("");
  const [label, setLabel] = useState("");
  const [scopes, setScopes] = useState<AppKeyScope[]>([]);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    start(async () => {
      const res = await createAppApiKey(slug, label, scopes);
      if ("error" in res && res.error) setError(res.error);
      else if ("plaintext" in res && res.plaintext) setCreated(res.plaintext);
    });
  }

  if (created) return (
    <div className={f.form}>
      <p className={f.text}>Copy it now: this value is never shown again.</p>
      <CopyLine value={created} label="Copy the key" />
      <div className={f.actions}><button type="button" className="btn primary" onClick={onClose}>Done, saved it</button></div>
    </div>
  );
  return (
    <form onSubmit={submit} className={f.form}>
      <div className={f.grid}>
        <Field label="App ID"><input className="input-ds" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="corvid" autoComplete="off" autoFocus /></Field>
        <Field label="Label, optional"><input className="input-ds" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Corvid connector" autoComplete="off" /></Field>
      </div>
      <fieldset className={f.field}>
        <legend className={f.label}>Permissions</legend>
        <div><button type="button" className="btn-text" onClick={() => setScopes([...CORVID_PRESET])}>Tick what Corvid needs</button></div>
        <ScopePicker value={scopes} onChange={setScopes} disabled={pending} />
      </fieldset>
      <FormEnd result={error ? { error } : null} pending={pending} busy="Creating..." disabled={!slug.trim() || scopes.length === 0} label="Create key"><button type="button" className="btn" onClick={onClose}>Cancel</button></FormEnd>
    </form>
  );
}
