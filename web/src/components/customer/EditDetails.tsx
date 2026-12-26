"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Section } from "@/components/frame/Section";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/input";
import { useBusy } from "@/lib/use-busy";
import { InPage } from "./InPage";
import s from "./form.module.css";
import r from "./record.module.css";

export type EditState<K extends string> = [K | boolean, (v: K | boolean) => void];
export interface DetailField<K extends string> { key: K; label: string; type?: "text" | "email" | "tel" | "url" | "note"; options?: { value: string; label: string }[]; required?: boolean; /** The page says it already: only in the form. */ onPage?: boolean }

const webHref = (v: string) => (/^https?:/i.test(v) ? v : `https://${v}`);

/** The facts we keep about a company or a person: read first, one button to change them. */
export function EditDetails<K extends string>({ fields, values, locked, edit, onSave, children }: {
  fields: DetailField<K>[]; values: Record<K, string>; locked?: boolean;
  /** Open or not, kept by the page when a button elsewhere opens it too: true, or the field to begin with. */
  edit?: EditState<K>;
  /** More <Fact>s after them, only to read. */
  children?: React.ReactNode;
  /** Only what was changed: the same record may be open in front of a colleague. */
  onSave: (changed: Partial<Record<K, string>>) => Promise<{ error?: string } | undefined>;
}) {
  const router = useRouter();
  const own = useState<K | boolean>(false), [editing, setEditing] = edit ?? own;
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const close = () => { setEditing(false); setError(null); };
  useEffect(() => { if (typeof editing === "string") (form.current?.elements.namedItem(editing) as HTMLElement | null)?.focus(); }, [editing]);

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

  const read = (f: DetailField<K>) => {
    const v = values[f.key];
    if (!v) return null;
    if (f.type === "url") return <a href={webHref(v)} target="_blank" rel="noopener noreferrer">{v.replace(/^https?:\/\/(www\.)?|\/$/gi, "")}</a>;
    if (f.type === "email") return <a href={`mailto:${v}`}>{v}</a>;
    if (f.type === "tel") return <a href={`tel:${v.replace(/[^\d+]/g, "")}`}>{v}</a>;
    return f.type === "note" ? <span style={{ whiteSpace: "pre-wrap" }}>{v}</span> : f.options?.find((o) => o.value === v)?.label ?? v;
  };
  const shown = fields.filter((f) => !f.onPage && values[f.key]);
  return (
    <Section title="Details" action={!locked && !editing && <button type="button" className="btn-text" onClick={() => setEditing(true)}>Change</button>}>
      {editing ? (
        <InPage label="Details" busy={pending} onClose={close}>
          <form ref={form} onSubmit={submit} className={s.form}>
            {fields.map((f, i) => (
              <FormField key={f.key} label={f.label} required={f.required}>
                {f.options ? (
                  <select name={f.key} className="input-ds" defaultValue={values[f.key]}>
                    {!values[f.key] && <option value="">Not set</option>}
                    {values[f.key] && !f.options.some((o) => o.value === values[f.key]) && <option value={values[f.key]}>{values[f.key]}</option>}
                    {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : f.type === "note" ? <textarea name={f.key} className="input-ds" rows={4} defaultValue={values[f.key]} />
                  : <Input name={f.key} type={f.type === "tel" ? "tel" : "text"} inputMode={f.type === "url" || f.type === "email" ? f.type : undefined} required={f.required} defaultValue={values[f.key]} autoFocus={editing === true && i === 0} autoComplete="off" />}
              </FormField>
            ))}
            {error && <p role="alert" className={s.error}>{error}</p>}
            <div className={s.end}>
              <button type="submit" className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
              <button type="button" className="btn" data-close disabled={pending} onClick={close}>Cancel</button>
            </div>
          </form>
        </InPage>
      ) : shown.length === 0 && !children ? <p className={r.muted}>Nothing else yet.</p>
        : <Facts>{shown.map((f) => <Fact key={f.key} label={f.label}>{read(f)}</Fact>)}{children}</Facts>}
    </Section>
  );
}
