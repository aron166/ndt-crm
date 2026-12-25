"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { EntitySearch } from "@/components/EntitySearch";
import { createTask, updateTask } from "@/app/actions/tasks";
import { COST_CODES, computeCostAmount, costCodeUnitHint } from "@/lib/tasks/costing";
import { getCostRates, type CostRateEntry } from "@/app/actions/cost-rates";
import { formatHUF } from "@/lib/utils";
import { onlyChanged } from "@/lib/form-changes";
import { FormField } from "@/components/ui/FormField";

interface TaskFormData {
  id?: number;
  title?: string;
  type?: string | null;
  category?: string | null;
  status?: string | null;
  dueDate?: string;
  estimatedMinutes?: number | null;
  description?: string | null;
  companyId?: number | null;
  companyName?: string | null;
  personId?: number | null;
  personName?: string | null;
  parentTaskId?: number | null;
  costCode?: string | null;
  costQuantity?: number | null;
  costUnit?: string | null;
  costUnitRate?: number | null;
}

interface TaskModalProps {
  open: boolean;
  onClose: () => void;
  initial?: TaskFormData;
}

const TYPES = [
  { value: "call",        label: "Hívás" },
  { value: "email",       label: "Email" },
  { value: "meeting",     label: "Találkozó" },
  { value: "document",    label: "Dokumentum" },
  { value: "field_visit", label: "Helyszíni munka" },
  { value: "internal",    label: "Belső" },
];

const STATUSES = [
  { value: "created",     label: "Kiírva" },
  { value: "in_progress", label: "Folyamatban" },
  { value: "done",        label: "Elvégezve" },
  { value: "cancelled",   label: "Törölve" },
];

export function TaskModal({ open, onClose, initial }: TaskModalProps) {
  // While a save runs the window stays: its answer may be a refusal, and a late one must not close the next window.
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <TaskForm key={initial?.id} onSaving={setSaving} onClose={onClose} initial={initial} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the window is open, so its state is always that of the task just opened. */
function TaskForm({ onClose, onSaving, initial }: Omit<TaskModalProps, "open"> & { onSaving: (saving: boolean) => void }) {
  const isEdit = !!initial?.id;
  const formRef = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState(initial?.type ?? "internal");
  const [status, setStatus] = useState(initial?.status ?? "created");
  const [company, setCompany] = useState<{ id: number; label: string } | null>(
    initial?.companyId ? { id: initial.companyId, label: initial.companyName ?? "" } : null
  );
  const [person, setPerson] = useState<{ id: number; label: string; sub?: string } | null>(
    initial?.personId ? { id: initial.personId, label: initial.personName ?? "" } : null
  );

  const [costCode, setCostCode] = useState(initial?.costCode ?? "");
  const [costQuantity, setCostQuantity] = useState(
    initial?.costQuantity != null ? String(initial.costQuantity) : ""
  );
  const [costUnit, setCostUnit] = useState(initial?.costUnit ?? "");
  const [costUnitRate, setCostUnitRate] = useState(
    initial?.costUnitRate != null ? String(initial.costUnitRate) : ""
  );

  const liveAmount = computeCostAmount(
    costQuantity.trim() ? Number(costQuantity.replace(",", ".")) : null,
    costUnitRate.trim() ? Number(costUnitRate.replace(",", ".")) : null,
  );

  // Rate card → auto-fill unit/rate when a cost code is picked (without clobbering edits).
  const [rates, setRates] = useState<CostRateEntry[]>([]);
  useEffect(() => {
    getCostRates().then(setRates).catch((e) => console.error("Díjszabás betöltése sikertelen", e));
  }, []);

  function handleCostCodeChange(v: string | null) {
    const code = !v || v === "none" ? "" : v;
    setCostCode(code);
    if (!code) return;
    const rate = rates.find((r) => r.code === code);
    if (!rate) return;
    if (!costUnit.trim() && rate.unit) setCostUnit(rate.unit);
    if (!costUnitRate.trim() && rate.unitRate != null) setCostUnitRate(String(rate.unitRate));
  }

  /** The whole form as it stands now, the parts outside plain inputs included. */
  function readForm(form: HTMLFormElement) {
    const data = new FormData(form);
    data.set("type", type ?? "internal");
    data.set("status", status ?? "created");
    data.set("companyId", company ? String(company.id) : "");
    data.set("personId", person ? String(person.id) : "");
    data.set("costCode", costCode);
    data.set("costQuantity", costQuantity);
    data.set("costUnit", costUnit);
    data.set("costUnitRate", costUnitRate);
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
    if (initial?.parentTaskId) data.set("parentTaskId", String(initial.parentTaskId));

    setError(null);
    onSaving(true);
    startTransition(async () => {
      try {
        const result = isEdit
          ? await updateTask(initial!.id!, data)
          : await createTask(data);
        if (result?.error) setError(result.error);
        else onClose();
      } finally { onSaving(false); }
    });
  }

  const dueDateValue = initial?.dueDate
    ? new Date(initial.dueDate).toISOString().split("T")[0]
    : "";

  const contextLocked = !!(initial?.companyId || initial?.personId);

  return (
      <>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Feladat szerkesztése" : "Új feladat"}</DialogTitle>
        </DialogHeader>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Cím" required>
            <Input
              name="title"
              defaultValue={initial?.title}
              placeholder="Feladat megnevezése"
              required
              autoFocus
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Típus">
              <Select value={type ?? "internal"} onValueChange={(v) => v && setType(v)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Határidő">
              <Input type="date" name="dueDate" defaultValue={dueDateValue} />
            </FormField>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Tervezett perc">
              <Input
                type="number"
                name="estimatedMinutes"
                defaultValue={initial?.estimatedMinutes ?? ""}
                placeholder="pl. 30"
                min={1}
              />
            </FormField>
            {isEdit && (
              <FormField label="Státusz">
                <Select value={status ?? "created"} onValueChange={(v) => v && setStatus(v)}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </div>

          <FormField label="Leírás">
            <Textarea
              name="description"
              defaultValue={initial?.description ?? ""}
              placeholder="Megjegyzések..."
              rows={2}
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Cég">
              <EntitySearch
                endpoint="/api/search/companies"
                placeholder="Keresés..."
                value={company}
                onChange={setCompany}
                disabled={contextLocked && !!initial?.companyId}
              />
            </FormField>
            <FormField label="Személy">
              <EntitySearch
                endpoint="/api/search/persons"
                placeholder="Keresés..."
                value={person}
                onChange={setPerson}
                disabled={contextLocked && !!initial?.personId}
              />
            </FormField>
          </div>

          <details
            className="rounded-[var(--ui-radius-control)] border border-[var(--ui-border)]"
            open={!!(initial?.costCode || type === "field_visit")}
          >
            <summary className="cursor-pointer list-none px-3 py-2 text-xs font-medium text-[var(--ui-text-muted)] flex items-center justify-between">
              <span>Költség / elszámolás</span>
              {liveAmount != null && (
                <span className="text-[var(--ui-text-muted)] tabular-nums">{formatHUF(liveAmount)}</span>
              )}
            </summary>
            <div className="px-3 pb-3 space-y-3">
              <FormField label="Költségkód">
                <Select value={costCode || "none"} onValueChange={handleCostCodeChange}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nincs</SelectItem>
                    {COST_CODES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <div className="grid grid-cols-3 gap-3">
                <FormField label="Mennyiség">
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    value={costQuantity}
                    onChange={(e) => setCostQuantity(e.target.value)}
                    placeholder="pl. 80"
                  />
                </FormField>
                <FormField label="Egység">
                  <Input
                    value={costUnit}
                    onChange={(e) => setCostUnit(e.target.value)}
                    placeholder={costCodeUnitHint(costCode) || "pl. m²"}
                  />
                </FormField>
                <FormField label="Egységár (Ft)">
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    value={costUnitRate}
                    onChange={(e) => setCostUnitRate(e.target.value)}
                    placeholder="pl. 300"
                  />
                </FormField>
              </div>
              <p className="text-xs text-[var(--ui-text-muted)]">
                Összeg:{" "}
                <span className="text-[var(--ui-text)] tabular-nums">
                  {liveAmount != null ? formatHUF(liveAmount) : "-"}
                </span>
                <span className="text-[var(--ui-text-muted)]"> · mennyiség × egységár, automatikusan</span>
              </p>
            </div>
          </details>

          {error && <p style={{ color: "var(--ui-danger-text)" }} className="text-sm">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Mégse
            </Button>
            <Button
              type="submit"
              disabled={isPending}
            >
              {isPending ? "Mentés..." : isEdit ? "Mentés" : "Létrehozás"}
            </Button>
          </DialogFooter>
        </form>
      </>
  );
}
