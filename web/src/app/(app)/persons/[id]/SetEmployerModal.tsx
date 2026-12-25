"use client";

import { useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EntitySearch } from "@/components/EntitySearch";
import { setCurrentEmployer } from "@/app/actions/contacts";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/ui/FormField";
import { useBusy } from "@/lib/use-busy";

interface Props {
  open: boolean;
  onClose: () => void;
  personId: number;
  /** Name of the person's current employer, if any — shown so the user sees what's being replaced. */
  currentCompanyName?: string | null;
}

/**
 * Set / change a person's current employer. Two modes:
 *  - "find": pick an EXISTING company (EntitySearch),
 *  - "create": type a NEW company that isn't in the DB yet.
 * Either way the server closes the old employment and opens a new one,
 * preserving the career history (Person ≠ Contact).
 */
export function SetEmployerModal({ open, onClose, personId, currentCompanyName }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"find" | "create">("find");
  const [company, setCompany] = useState<{ id: number; label: string; sub?: string } | null>(null);
  const [isPending, startTransition] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  function handleClose() {
    setError(null);
    setCompany(null);
    setMode("find");
    onClose();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;

    const data = new FormData(form);
    data.set("personId", String(personId));

    if (mode === "find") {
      if (!company) { setError("Select a company, or switch to the 'New company' tab"); return; }
      data.set("companyId", String(company.id));
    }

    setError(null);
    startTransition(async () => {
      try {
        const res = await setCurrentEmployer(data);
        if (res?.error) { setError(res.error); return; }
        router.refresh();
        handleClose();
      } catch {
        setError("Something went wrong while saving. Try again.");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !isPending && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set employer</DialogTitle>
        </DialogHeader>

        {currentCompanyName && (
          <p className="text-xs text-[var(--ui-text-muted)] rounded-[var(--ui-radius-control)] bg-[var(--ui-surface-muted)] px-3 py-2">
            Current: <span className="text-[var(--ui-text)] font-medium">{currentCompanyName}</span>: this one ends and the new one becomes current.
          </p>
        )}

        <div className="flex gap-0.5 p-[3px] mb-1 rounded-[var(--ui-radius-control)] bg-[var(--ui-surface-muted)]">
          <button
            type="button"
            onClick={() => setMode("find")}
            className={`flex-1 min-h-11 sm:min-h-9 rounded-[var(--ui-radius-control)] text-sm font-medium transition-colors ${
              mode === "find"
                ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-[var(--ui-shadow-raised)]"
                : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
            }`}
          >
            Existing company
          </button>
          <button
            type="button"
            onClick={() => setMode("create")}
            className={`flex-1 min-h-11 sm:min-h-9 rounded-[var(--ui-radius-control)] text-sm font-medium transition-colors ${
              mode === "create"
                ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-[var(--ui-shadow-raised)]"
                : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
            }`}
          >
            New company
          </button>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          {mode === "find" ? (
            <FormField label="Search company" required>
              <EntitySearch
                endpoint="/api/search/companies"
                placeholder="Company name, tax number..."
                value={company}
                onChange={setCompany}
              />
            </FormField>
          ) : (
            <>
              <FormField label="New company name" required>
                <Input name="newCompanyName" placeholder="e.g. NDT Global Kft." autoFocus required={mode === "create"} />
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Tax number">
                  <Input name="newCompanyVat" placeholder="12345678-2-01" />
                </FormField>
                <FormField label="Town">
                  <Input name="newCompanyCity" placeholder="Budapest" />
                </FormField>
              </div>
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Role">
              <Input name="role" placeholder="e.g. Engineer, Manager..." />
            </FormField>
            <FormField label="Start date">
              <Input name="startedAt" type="date" />
            </FormField>
          </div>

          {error && <p style={{ color: "var(--ui-danger-text)" }} className="text-sm">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isPending}
            >
              {isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
