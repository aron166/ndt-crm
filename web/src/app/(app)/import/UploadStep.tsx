import { Upload } from "lucide-react";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import type { ImportEntity } from "@/lib/import/fields";
import s from "./import.module.css";

const KINDS: [ImportEntity, string][] = [["company", "Companies"], ["person", "People"]];

/** Step one: what is in the file, and the file. */
export function UploadStep({ entity, onEntity, loading, error, onFile }: { entity: ImportEntity; onEntity: (e: ImportEntity) => void; loading: boolean; error: string | null; onFile: (file: File) => void }) {
  return (
    <Section title="File">
      <div className={f.form}>
        <fieldset className={f.field}>
          <legend className={f.label}>What is in it</legend>
          <div className={f.actions}>
            {KINDS.map(([key, label]) => <label key={key} className={f.check}><input type="radio" name="entity" checked={entity === key} onChange={() => onEntity(key)} /><span>{label}</span></label>)}
          </div>
        </fieldset>
        <div>
          <label className={`btn primary ${s.file}`} data-busy={loading || undefined}>
            <Upload aria-hidden />{loading ? "Reading..." : "Choose a file"}
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" disabled={loading} onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file); e.target.value = ""; }} />
          </label>
        </div>
        <p className={f.hint}>Excel or CSV, up to 10,000 rows. Nothing is saved before you have seen the preview.</p>
        {error && <p className={f.error} role="alert">{error}</p>}
      </div>
    </Section>
  );
}
