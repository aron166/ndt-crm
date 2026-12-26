"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveOwnValuesAction } from "@/app/actions/sales-setup";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Section } from "@/components/frame/Section";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/input";
import { cleanValue, showValue, TEXT_MAX, type FieldOn, type OwnField, type OwnValues } from "@/lib/own-fields";
import { useBusy } from "@/lib/use-busy";
import { InPage } from "@/components/customer/InPage";
import s from "@/components/customer/form.module.css";

/** The fields this business added for itself. Nothing at all while it has none. */
export function OwnFields({ on, id, fields, values, locked }: { on: FieldOn; id: number; fields: OwnField[]; values: OwnValues; locked?: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  if (fields.length === 0) return null;

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    // Only what changed: the same record may be open in front of a colleague.
    const changed = Object.fromEntries(fields.map((f) => [f.key, String(fd.get(f.key) ?? "")] as const).filter(([k, v]) => v.trim() !== shownIn(fields.find((f) => f.key === k)!, values[k] ?? "")));
    setError(null);
    if (Object.keys(changed).length === 0) { setEditing(false); return; }
    start(async () => {
      try {
        const res = await saveOwnValuesAction(on, id, changed);
        if ("error" in res) { setError(res.error); return; }
        setEditing(false);
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  }

  const close = () => { setEditing(false); setError(null); };
  const known = Object.keys(values).length > 0;
  return (
    <Section title="Your fields" action={!locked && !editing && <button type="button" className="btn-text" onClick={() => setEditing(true)}>{known ? "Change" : "Fill in"}</button>}>
      {editing ? (
        <InPage label="Your fields" busy={pending} onClose={close}>
          <form onSubmit={save} className={s.form}>
            {fields.map((f, i) => <FormField key={f.key} label={f.beforeOffer ? `${f.label} (before an offer)` : f.label}><Field f={f} value={values[f.key] ?? ""} autoFocus={i === 0} /></FormField>)}
            {error && <p role="alert" className={s.error}>{error}</p>}
            <div className={s.end}>
              <button type="submit" className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
              <button type="button" className="btn" data-close disabled={pending} onClick={close}>Cancel</button>
            </div>
          </form>
        </InPage>
      ) : (
        <Facts>
          {fields.map((f) => <Fact key={f.key} label={f.label}>{values[f.key] ? showValue(f, values[f.key]) : <span className={s.empty}>{f.beforeOffer ? "Needed before an offer" : "Not known"}</span>}</Fact>)}
        </Facts>
      )}
    </Section>
  );
}

/** What the form opens with. A day or a yes or no cannot show a word from when the field was text: it is empty then, and stays as it is unless something is chosen. */
const shownIn = (f: OwnField, value: string) => ((f.type === "date" || f.type === "yes_no") && "error" in cleanValue(f, value) ? "" : value);

/** `id` comes from FormField, so the label belongs to it. */
function Field({ f, value: stored, autoFocus, id }: { f: OwnField; value: string; autoFocus: boolean; id?: string }) {
  const value = shownIn(f, stored);
  if (f.type === "choice" || f.type === "yes_no") {
    const options = f.type === "yes_no" ? [["yes", "Yes"], ["no", "No"]] : [...new Set([...f.options, ...(value ? [value] : [])])].map((o) => [o, o]);
    return <select id={id} name={f.key} className="input-ds" defaultValue={value} autoFocus={autoFocus}><option value="">Not known</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  }
  if (f.type === "date") return <Input id={id} name={f.key} type="date" defaultValue={value} autoFocus={autoFocus} />;
  return <Input id={id} name={f.key} inputMode={f.type === "number" ? "decimal" : undefined} maxLength={TEXT_MAX} defaultValue={value} autoFocus={autoFocus} autoComplete="off" />;
}
