"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/input";
import { useBusy } from "@/lib/use-busy";
import c from "./customer.module.css";

export interface DetailField<K extends string> { key: K; label: string; type?: "text" | "email" | "tel" | "url" | "note"; options?: { value: string; label: string }[]; required?: boolean }

/** The facts we keep about a company or a person: read first, one button to change them. */
export function EditDetails<K extends string>({ fields, values, locked, onSave, extra }: {
  fields: DetailField<K>[]; values: Record<K, string>; locked?: boolean; extra?: React.ReactNode;
  /** Only what was changed: the same record may be open in front of a colleague. */
  onSave: (changed: Partial<Record<K, string>>) => Promise<{ error?: string } | undefined>;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const next = Object.fromEntries(fields.map((f) => [f.key, String(fd.get(f.key) ?? "").trim()] as const).filter(([k, v]) => v !== values[k].trim())) as Partial<Record<K, string>>;
    setError(null);
    start(async () => {
      try {
        const res = await onSave(next);
        if (res?.error) { setError(res.error); return; }
        setEditing(false);
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  }

  if (editing) return (
    <form onSubmit={submit} className={c.form}>
      <div className={c.fields}>
        {fields.map((f, i) => (
          <FormField key={f.key} label={f.label} required={f.required}>
            {f.options ? (
              <select name={f.key} className="input-ds" defaultValue={values[f.key]}>
                {!values[f.key] && <option value="">Not set</option>}
                {values[f.key] && !f.options.some((o) => o.value === values[f.key]) && <option value={values[f.key]}>{values[f.key]}</option>}
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === "note" ? <textarea name={f.key} className="input-ds" rows={4} defaultValue={values[f.key]} />
              : <Input name={f.key} type={f.type === "tel" ? "tel" : "text"} inputMode={f.type === "url" || f.type === "email" ? f.type : undefined} required={f.required} defaultValue={values[f.key]} autoFocus={i === 0} autoComplete="off" />}
          </FormField>
        ))}
      </div>
      {error && <p role="alert" className={c.error}>{error}</p>}
      <div className={c.actions}>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => { setEditing(false); setError(null); }}>Cancel</Button>
      </div>
    </form>
  );
  const shown = fields.filter((f) => values[f.key]);
  const text = (f: DetailField<K>) => f.options?.find((o) => o.value === values[f.key])?.label ?? values[f.key];
  return (
    <div className={c.form}>
      {(shown.length > 0 || extra) && (
        <dl className={c.facts}>
          {shown.map((f) => <div key={f.key}><dt>{f.label}</dt><dd>{f.type === "url" ? <a href={/^https?:/i.test(values[f.key]) ? values[f.key] : `https://${values[f.key]}`} target="_blank" rel="noopener noreferrer">{values[f.key].replace(/^https?:\/\//i, "")}</a> : text(f)}</dd></div>)}
          {extra}
        </dl>
      )}
      {!locked && <div><Button type="button" variant="outline" onClick={() => setEditing(true)}>Change</Button></div>}
    </div>
  );
}

export function FactRow({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}
