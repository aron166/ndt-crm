import Link from "next/link";
import { Mark, type MarkTone } from "@/components/Mark";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Section } from "@/components/frame/Section";
import { Table, type Col } from "@/components/frame/Table";
import f from "@/components/frame/form.module.css";
import { en } from "@/lib/en";
import type { ImportEntity } from "@/lib/import/fields";
import type { ImportResult } from "@/lib/import/types";

type Row = ImportResult["sample"][number];
const TONE: Partial<Record<Row["status"], MarkTone>> = { új: "accepted", hiba: "lost" };
// The import's result texts come from the API in Hungarian, several joined with "; ".
const detail = (d?: string) => d?.split("; ").map((x) => en(x)).join("; ");

/** Step three: what the import would do, then what it did. */
export function ResultStep({ entity, result: r, done, loading, error, onBack, onConfirm, onReset }: {
  entity: ImportEntity; result: ImportResult; done: boolean; loading: boolean; error: string | null; onBack: () => void; onConfirm: () => void; onReset: () => void;
}) {
  const cols: Col<Row>[] = [
    { key: "status", label: "Result", width: 130, phone: "value", cell: (x) => <Mark tone={TONE[x.status]}>{en(x.status) ?? x.status}</Mark> },
    { key: "row", label: "Row", width: 64, num: true, cell: (x) => <span className={f.muted}>{x.row}</span> },
  ];
  return (
    <>
      <Section title={done ? "Imported" : "Preview"} count={done ? undefined : "nothing is saved yet"}>
        <Facts>
          <Fact label="New">{r.created}</Fact>
          <Fact label="Existing">{r.matched}{r.notesAppended > 0 && `, ${r.notesAppended} ${done ? "got" : "will get"} an import note`}</Fact>
          <Fact label="Skipped">{r.skipped}</Fact>
          <Fact label="Errors">{r.errors.length}</Fact>
          {entity === "person" && r.companiesCreated + r.contactsCreated > 0 && <Fact label={done ? "Also made" : "Also makes"}>{r.companiesCreated} companies, {r.contactsCreated} links between a person and a company</Fact>}
        </Facts>
        <div className={f.form}>
          {error && <p className={f.error} role="alert">{error}</p>}
          <div className={f.actions}>
            {done ? <>
              <Link href={entity === "company" ? "/companies" : "/persons"} className="btn primary">{entity === "company" ? "Open companies" : "Open people"}</Link>
              <button type="button" onClick={onReset} className="btn">New import</button>
            </> : <>
              <button type="button" className="btn primary" onClick={onConfirm} disabled={loading || r.created + r.matched + r.contactsCreated === 0}>{loading ? "Importing..." : `Confirm import, ${r.created} new`}</button>
              <button type="button" onClick={onBack} disabled={loading} className="btn">Back</button>
            </>}
          </div>
        </div>
      </Section>
      <Section title="Rows" count={r.sample.length < r.total ? `the first ${r.sample.length} of ${r.total}` : r.total}>
        <div className={f.flush}><Table label="Rows of the file" rows={r.sample} cols={cols} rowKey={(x) => x.row} nameLabel="Name" name={(x) => en(x.label) ?? x.label} about={(x) => detail(x.detail)} /></div>
      </Section>
    </>
  );
}
