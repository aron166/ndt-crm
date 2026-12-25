"use client";

import { useEffect, useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { EntitySearch } from "@/components/EntitySearch";
import { createDeal, updateDeal } from "@/app/actions/deals";
import { onlyChanged } from "@/lib/form-changes";
import { FormField } from "@/components/ui/FormField";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

interface CustomField {
  id: number; key: string; label: string; type: string;
  required: boolean; options: unknown;
}

interface Pipeline {
  id: number;
  stages: { id: number; name: string; color: string; isTerminalWon: boolean; isTerminalLost: boolean }[];
  customFields: CustomField[];
}

interface DealFormData {
  id?: number;
  title?: string;
  value?: string;
  stageId?: number;
  companyId?: number;
  companyName?: string;
  personId?: number;
  personName?: string;
  expectedCloseDate?: string;
  customFieldValues?: Record<string, string>;
}

interface DealModalProps {
  open: boolean;
  onClose: () => void;
  pipeline: Pipeline;
  initial?: DealFormData;
}

export function DealModal({ open, onClose, pipeline, initial }: DealModalProps) {
  // While a save runs the window stays: its answer may be a refusal, and a late one must not close the next window.
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DealForm key={initial?.id} onSaving={setSaving} onClose={onClose} pipeline={pipeline} initial={initial} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the window is open, so its state is always that of the deal just opened. */
function DealForm({ onClose, onSaving, pipeline, initial }: Omit<DealModalProps, "open"> & { onSaving: (saving: boolean) => void }) {
  const isEdit = !!initial?.id;
  const formRef = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useBusy();
  const [error, setError] = useState<string | null>(null);
  // As they were when the window opened: a field switched to another type by a refresh would lose what it holds.
  const [customFields] = useState(pipeline.customFields);

  const [stageId, setStageId] = useState<string>(
    initial?.stageId ? String(initial.stageId)
      : String(pipeline.stages.find((s) => !s.isTerminalWon && !s.isTerminalLost)?.id ?? pipeline.stages[0]?.id ?? "")
  );
  const [company, setCompany] = useState<{ id: number; label: string } | null>(
    initial?.companyId ? { id: initial.companyId, label: initial.companyName ?? "" } : null
  );
  const [person, setPerson] = useState<{ id: number; label: string; sub?: string } | null>(
    initial?.personId ? { id: initial.personId, label: initial.personName ?? "" } : null
  );

  /** The whole form as it stands now, the parts outside plain inputs included. */
  function readForm(form: HTMLFormElement) {
    const data = new FormData(form);
    data.set("stageId", stageId);
    data.set("companyId", company ? String(company.id) : "");
    data.set("personId", person ? String(person.id) : "");
    return data;
  }

  // What the form held when it opened: an edit sends only what differs (lib/form-changes.ts).
  const opened = useRef<FormData | null>(null);
  useEffect(() => {
    if (formRef.current) opened.current = readForm(formRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the window opens
  }, []);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;
    const data = isEdit ? onlyChanged(readForm(form), opened.current) : readForm(form);
    data.set("pipelineId", String(pipeline.id));

    // The browser checks every other required field, but knows no "at least one of these boxes".
    const missing = customFields.find((f) => f.required && f.type === "multi_select" && form.querySelector(`[name="${CSS.escape(`cf_${f.key}[]`)}"]`)
      && !new FormData(form).getAll(`cf_${f.key}[]`).some(Boolean));
    if (missing) { setError(`${missing.label}: select at least one`); return; }
    if (isEdit && data.get("companyId") && person && !data.has("personId")
      && !confirm(`You picked a different company, but the contact is still ${person.label}. Save anyway?`)) return;

    setError(null);
    onSaving(true);
    startTransition(async () => {
      try {
        const result = isEdit
          ? await updateDeal(initial!.id!, data)
          : await createDeal(data);
        if (result?.error) setError(result.error);
        else onClose();
      } finally { onSaving(false); }
    });
  }

  const activeStages = pipeline.stages.filter((s) => !s.isTerminalWon && !s.isTerminalLost);
  const terminalStages = pipeline.stages.filter((s) => s.isTerminalWon || s.isTerminalLost);

  return (
      <>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit job" : "New job"}</DialogTitle>
        </DialogHeader>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Title" required>
            <Input name="title" defaultValue={initial?.title} placeholder="Job name" required autoFocus />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Stage">
              <Select value={stageId} onValueChange={(v) => v && setStageId(v)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {activeStages.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      <span className="flex items-center gap-2">
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.color, flexShrink: 0, display: "inline-block" }} />
                        {en(s.name)}
                      </span>
                    </SelectItem>
                  ))}
                  {terminalStages.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      <span className="flex items-center gap-2">
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.color, flexShrink: 0, display: "inline-block" }} />
                        {en(s.name)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Value (HUF)">
              <Input type="number" name="value" defaultValue={initial?.value} placeholder="e.g. 850000" min={0} />
            </FormField>
          </div>

          <FormField label="Company" required>
            <EntitySearch endpoint="/api/search/companies" placeholder="Search..." value={company} onChange={setCompany} />
          </FormField>

          <FormField label="Contact">
            <EntitySearch endpoint="/api/search/persons" placeholder="Search..." value={person} onChange={setPerson} />
          </FormField>

          <FormField label="Expected close">
            <Input type="date" name="expectedCloseDate" defaultValue={initial?.expectedCloseDate} />
          </FormField>

          {/* Dynamic custom fields */}
          {customFields.length > 0 && (
            <div style={{ borderTop: "1px solid var(--ui-border)", paddingTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--ui-text-muted)", marginBottom: 10 }}>
                Custom fields
              </div>
              <div className="space-y-3">
                {customFields.map((f) => {
                  const savedVal = initial?.customFieldValues?.[f.key] ?? "";
                  const listed = Array.isArray(f.options) ? (f.options as string[]) : [];
                  // A saved choice taken off the list since is still offered, or saving anything else would clear it.
                  const saved = f.type === "multi_select" ? savedVal.split(",") : f.type === "single_select" ? [savedVal] : [];
                  const opts = [...listed, ...saved.filter((v) => v && !listed.includes(v))];
                  return (
                    <FormField key={f.key} label={en(f.label)} required={f.required}>
                      {f.type === "text" && (
                        <Input name={`cf_${f.key}`} defaultValue={savedVal} required={f.required} />
                      )}
                      {f.type === "number" && (
                        <Input type="number" name={`cf_${f.key}`} defaultValue={savedVal} required={f.required} />
                      )}
                      {f.type === "date" && (
                        <Input type="date" name={`cf_${f.key}`} defaultValue={savedVal} required={f.required} />
                      )}
                      {f.type === "single_select" && opts.length > 0 && (
                        <select
                          name={`cf_${f.key}`}
                          defaultValue={savedVal}
                          required={f.required}
                          style={{ width: "100%", padding: "6px 8px", background: "var(--ui-surface)", border: "1px solid var(--ui-border-strong)", borderRadius: "var(--ui-radius-control)", color: "var(--ui-text)", fontSize: 14, minHeight: 40 }}
                        >
                          <option value="">-</option>
                          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      )}
                      {f.type === "multi_select" && opts.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-1">
                          {/* A form posts nothing when no box is ticked: this says the field was shown. */}
                          <input type="hidden" name={`cf_${f.key}[]`} value="" />
                          {opts.map((o) => {
                            const checked = savedVal.split(",").includes(o);
                            return (
                              <label key={o} className="flex items-center gap-1.5 cursor-pointer" style={{ fontSize: 14, color: "var(--ui-text)" }}>
                                <input type="checkbox" name={`cf_${f.key}[]`} value={o} defaultChecked={checked} />
                                {o}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </FormField>
                  );
                })}
              </div>
            </div>
          )}

          {error && <p className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>Cancel</Button>
            <Button type="submit" className="btn primary" disabled={isPending}>
              {isPending ? "Saving..." : isEdit ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </>
  );
}
