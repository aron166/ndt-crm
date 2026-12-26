"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { removeOwnField, saveOwnField } from "@/app/actions/sales-setup";
import { Plus } from "lucide-react";
import { Field } from "@/components/frame/Field";
import { FormEnd } from "@/components/frame/FormEnd";
import { Section } from "@/components/frame/Section";
import c from "@/components/frame/form.module.css";
import { FIELD_TYPE_LABEL, FIELD_TYPES, type FieldOn, type FieldType, type OwnField } from "@/lib/own-fields";
import { useBusy } from "@/lib/use-busy";

export function OwnFieldsForm({ on, title, fields }: { on: FieldOn; title: string; fields: OwnField[] }) {
  const router = useRouter();
  const [form, setForm] = useState<OwnField | "new" | null>(null);
  const [type, setType] = useState<FieldType>("text");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const old = form === "new" ? null : form;
  const open = (f: OwnField | "new") => { setForm(f); setType(f === "new" ? "text" : f.type); setError(null); };

  function run(work: () => ReturnType<typeof removeOwnField>) {
    setError(null);
    start(async () => {
      try {
        const res = await work();
        if ("error" in res) { setError(res.error); return; }
        setForm(null);
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(() => saveOwnField(on, { key: old?.key, label: String(fd.get("label") ?? ""), type, options: String(fd.get("options") ?? "").split("\n"), beforeOffer: fd.get("beforeOffer") === "on" }));
  }
  const remove = (f: OwnField) => {
    if (confirm(`Take “${f.label}” off the screens? What was written in it is kept, and comes back if you add a field with the same name.`)) run(() => removeOwnField(on, f.key));
  };

  return (
    <Section title={title} count={fields.length || undefined} action={!form && <button type="button" className="btn-text" onClick={() => open("new")}><Plus size={16} aria-hidden /> Field</button>}>
      {fields.length === 0 && !form && <p className={c.hint}>None yet.</p>}
      {fields.length > 0 && (
        <ul className={c.lines}>
          {fields.map((f) => (
            <li key={f.key} className={c.line}>
              <span>{f.label} <span className={c.muted}>{[FIELD_TYPE_LABEL[f.type], f.options.join(", "), f.beforeOffer && "needed before an offer"].filter(Boolean).join(", ")}</span></span>
              <button type="button" className="btn sm" disabled={pending} aria-label={`Change ${f.label}`} onClick={() => open(f)}>Change</button>
              <button type="button" className="btn ghost sm" disabled={pending} aria-label={`Remove ${f.label}`} onClick={() => remove(f)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {!form && error && <p className={c.error} role="alert">{error}</p>}
      {form && (
        <form key={old?.key ?? "new"} onSubmit={submit} className={c.form}>
          <div className={c.grid}>
            <Field label="Name of the field"><input className="input-ds" name="label" required maxLength={60} autoFocus autoComplete="off" defaultValue={old?.label ?? ""} placeholder={on === "company" ? "e.g. Payment terms" : "e.g. Slab thickness"} /></Field>
            <Field label="What goes in it">
              <select className="input-ds" value={type} disabled={old != null} onChange={(e) => setType(e.target.value as FieldType)}>
                {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}
              </select>
            </Field>
          </div>
          {type === "choice" && <Field label="The choices, one per line"><textarea name="options" className="input-ds" rows={4} required defaultValue={old?.options.join("\n") ?? ""} /></Field>}
          <label className={c.check}><input type="checkbox" name="beforeOffer" defaultChecked={old?.beforeOffer ?? false} /><span>Has to be filled in before an offer</span></label>
          <FormEnd result={error ? { error } : null} pending={pending} label={old ? "Save" : "Add the field"}><button type="button" className="btn" disabled={pending} onClick={() => setForm(null)}>Cancel</button></FormEnd>
        </form>
      )}
    </Section>
  );
}
