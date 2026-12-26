"use client";

import { useState } from "react";
import { addSuppression } from "@/app/actions/suppressions";
import { Field } from "@/components/frame/Field";
import { FormEnd } from "@/components/frame/FormEnd";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function SuppressionForm({ onClose }: { onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const res = await addSuppression(fd);
      if ("error" in res && res.error) setError(res.error);
      else onClose();
    });
  }

  return (
    <form onSubmit={submit} className={f.form}>
      <div className={f.grid}>
        <Field label="Email address or domain" wide><input name="target" required autoFocus placeholder="name@company.hu or company.hu" autoComplete="off" className="input-ds" /></Field>
        <Field label="Asked on"><input name="requestedAt" type="date" required className="input-ds" /></Field>
        <Field label="Channel">
          <select name="channel" defaultValue="" className="input-ds">
            <option value="">Not known</option>
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="linkedin">LinkedIn</option>
            <option value="in_person">In person</option>
          </select>
        </Field>
        <Field label="Source"><input name="source" maxLength={200} className="input-ds" /></Field>
        <Field label="Note"><input name="note" maxLength={1000} className="input-ds" /></Field>
      </div>
      <FormEnd result={error ? { error } : null} pending={pending} label="Add to the list" busy="Adding..."><button type="button" className="btn" onClick={onClose}>Cancel</button></FormEnd>
    </form>
  );
}
