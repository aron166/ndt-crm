"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { en } from "@/lib/en";
import { fieldsFor, guessMapping, type ImportEntity } from "@/lib/import/fields";
import type { ImportResult } from "@/lib/import/types";
import { MapStep, type ParsedSheet } from "./MapStep";
import { ResultStep } from "./ResultStep";
import { UploadStep } from "./UploadStep";

export function ImportWizard() {
  const router = useRouter();

  const [entity, setEntity] = useState<ImportEntity>("company");
  const [step, setStep] = useState<"upload" | "map" | "result">("upload");
  const [sheets, setSheets] = useState<ParsedSheet[] | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [fileName, setFileName] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dryResult, setDryResult] = useState<ImportResult | null>(null);
  const [finalResult, setFinalResult] = useState<ImportResult | null>(null);

  const fields = useMemo(() => fieldsFor(entity), [entity]);
  const activeSheet = sheets?.[sheetIdx] ?? null;

  const requiredOk = useMemo(() => {
    const t = new Set(Object.values(mapping));
    return entity === "company"
      ? t.has("name")
      : t.has("fullName") || t.has("lastName") || t.has("firstName");
  }, [mapping, entity]);

  function reset() {
    setSheets(null); setSheetIdx(0); setFileName(""); setMapping({});
    setDryResult(null); setFinalResult(null); setError(null); setTruncated(false);
    setStep("upload");
  }

  async function handleFile(file: File) {
    setLoading(true); setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/import/parse", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) { setError(en(data.error) ?? "Could not process the file."); return; }
      const parsed: ParsedSheet[] = data.sheets;
      setSheets(parsed);
      setSheetIdx(0);
      setFileName(file.name);
      setTruncated(Boolean(data.truncated));
      setMapping(guessMapping(parsed[0].columns, entity));
      setStep("map");
    } catch {
      setError("Could not read the file.");
    } finally {
      setLoading(false);
    }
  }

  function chooseSheet(idx: number) {
    setSheetIdx(idx);
    if (sheets) setMapping(guessMapping(sheets[idx].columns, entity));
  }

  function setColumnField(col: string, field: string) {
    setMapping((prev) => {
      const next = { ...prev };
      // keep each target field assigned to at most one column
      if (field) {
        for (const c of Object.keys(next)) if (next[c] === field) next[c] = "";
      }
      next[col] = field;
      return next;
    });
  }

  async function runCommit(dryRun: boolean) {
    if (!activeSheet) return;
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entity, mapping, rows: activeSheet.rows, dryRun, fileName }),
      });
      const data = await res.json();
      if (!res.ok) { setError(en(data.error) ?? "Import error."); return; }
      if (dryRun) { setDryResult(data); setStep("result"); }
      else { setFinalResult(data); router.refresh(); }
    } catch {
      setError("Import failed.");
    } finally {
      setLoading(false);
    }
  }

  if (step === "upload") return <UploadStep entity={entity} onEntity={setEntity} loading={loading} error={error} onFile={handleFile} />;
  if (step === "result" && dryResult) {
    return <ResultStep entity={entity} result={finalResult ?? dryResult} done={finalResult != null} loading={loading} error={error} onBack={() => setStep("map")} onConfirm={() => runCommit(false)} onReset={reset} />;
  }
  return (
    <MapStep entity={entity} fileName={fileName} sheets={sheets ?? []} sheetIdx={sheetIdx} onSheet={chooseSheet} truncated={truncated} fields={fields} mapping={mapping} onField={setColumnField}
      ready={requiredOk} loading={loading} error={error} onPreview={() => runCommit(true)} onReset={reset} />
  );
}
