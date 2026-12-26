"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { removeOwnField, saveOwnField } from "@/app/actions/sales-setup";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/input";
import k from "@/components/astryx/page.module.css";
import { FIELD_TYPE_LABEL, FIELD_TYPES, type FieldOn, type FieldType, type OwnField } from "@/lib/own-fields";
import { useBusy } from "@/lib/use-busy";
import s from "./sales.module.css";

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
    <div className={s.form}>
      <h2 className={k.h2}>{title}</h2>
      {fields.length === 0 && !form && <p className={k.muted}>None yet.</p>}
      {fields.length > 0 && (
        <ul className={s.list}>
          {fields.map((f) => (
            <li key={f.key} className={s.item}>
              <span className={s.itemMain}><strong>{f.label}</strong><span className={k.muted}>{[FIELD_TYPE_LABEL[f.type], f.options.join(", "), f.beforeOffer && "needed before an offer"].filter(Boolean).join(" · ")}</span></span>
              <Button type="button" variant="outline" disabled={pending} aria-label={`Change ${f.label}`} onClick={() => open(f)}>Change</Button>
              <Button type="button" variant="ghost" disabled={pending} aria-label={`Remove ${f.label}`} onClick={() => remove(f)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      {form ? (
        <form key={old?.key ?? "new"} onSubmit={submit} className={s.form}>
          <div className={s.fields}>
            <FormField label="Name of the field" required><Input name="label" required maxLength={60} autoFocus autoComplete="off" defaultValue={old?.label ?? ""} placeholder={on === "company" ? "e.g. Payment terms" : "e.g. Slab thickness"} /></FormField>
            <FormField label="What goes in it">
              <select className="input-ds" value={type} disabled={old != null} onChange={(e) => setType(e.target.value as FieldType)}>
                {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}
              </select>
            </FormField>
          </div>
          {type === "choice" && <FormField label="The choices, one per line" required><textarea name="options" className="input-ds" rows={4} required defaultValue={old?.options.join("\n") ?? ""} /></FormField>}
          <label className={s.check}><input type="checkbox" name="beforeOffer" defaultChecked={old?.beforeOffer ?? false} /><span>Has to be filled in before an offer</span></label>
          {error && <p className={k.error} role="alert">{error}</p>}
          <div className={s.end}>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : old ? "Save" : "Add the field"}</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          {error && <p className={k.error} role="alert">{error}</p>}
          <div><Button type="button" variant="outline" onClick={() => open("new")}>+ Field</Button></div>
        </>
      )}
    </div>
  );
}
