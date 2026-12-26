import { Pick } from "@/components/frame/Pick";
import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import type { ImportEntity, fieldsFor } from "@/lib/import/fields";

export interface ParsedSheet { name: string; columns: string[]; rows: Record<string, unknown>[] }

/** Step two: which column of the file goes into which field. */
export function MapStep({ entity, fileName, sheets, sheetIdx, onSheet, truncated, fields, mapping, onField, ready, loading, error, onPreview, onReset }: {
  entity: ImportEntity; fileName: string; sheets: ParsedSheet[]; sheetIdx: number; onSheet: (i: number) => void; truncated: boolean;
  fields: ReturnType<typeof fieldsFor>; mapping: Record<string, string>; onField: (col: string, field: string) => void;
  /** The name has a column. */
  ready: boolean; loading: boolean; error: string | null; onPreview: () => void; onReset: () => void;
}) {
  const sheet = sheets[sheetIdx];
  const sample = (col: string) => {
    const row = sheet.rows.find((r) => r[col] != null && String(r[col]).trim() !== "");
    return row ? String(row[col]) : "";
  };
  const cols: Col<string>[] = [{
    key: "field", label: "CRM field", width: 210, phone: "act",
    cell: (col) => (
      <Pick label={`CRM field of ${col}`} value={mapping[col] ?? ""} onChange={(e) => onField(col, e.target.value)}>
        <option value="">Skip</option>
        {fields.map((x) => <option key={x.key} value={x.key}>{x.label}{x.required ? " *" : ""}</option>)}
      </Pick>
    ),
  }];
  return (
    <Section title="Match the columns" count={`${fileName}, ${sheet.rows.length.toLocaleString("en-GB")} rows, ${entity === "company" ? "companies" : "people"}`} action={<button type="button" className="btn-text" onClick={onReset}>Another file</button>}>
      {sheets.length > 1 && (
        <div className={f.actions}>
          <span className={f.muted}>Sheet</span>
          <Pick label="Sheet" value={String(sheetIdx)} onChange={(e) => onSheet(Number(e.target.value))}>{sheets.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}</Pick>
        </div>
      )}
      {truncated && <p className={f.error} role="status">The file has more than 10,000 rows: only the first 10,000 are imported.</p>}
      <div className={f.flush}><Table label="Columns of the file" rows={sheet.columns} cols={cols} rowKey={(c) => c} nameLabel="File column" name={(c) => c} about={sample} /></div>
      <div className={f.form}>
        {!ready && <p className={f.hint}>{entity === "company" ? "Set which column is the company name." : "Set the name: one column for the full name, or last and first name."}</p>}
        {error && <p className={f.error} role="alert">{error}</p>}
        <div className={f.actions}><button type="button" className="btn primary" onClick={onPreview} disabled={loading || !ready}>{loading ? "Checking..." : "Preview"}</button></div>
      </div>
    </Section>
  );
}
