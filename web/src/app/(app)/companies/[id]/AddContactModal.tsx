"use client";

import { useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EntitySearch } from "@/components/EntitySearch";
import { addContact, createPersonAndLink } from "@/app/actions/contacts";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/ui/FormField";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

interface AddContactModalProps {
  open: boolean;
  onClose: () => void;
  companyId: number;
}

export function AddContactModal({ open, onClose, companyId }: AddContactModalProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"find" | "create">("find");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));
  const [person, setPerson] = useState<{ id: number; label: string; sub?: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  function handleClose() {
    setError(null);
    setPerson(null);
    setMode("find");
    onClose();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;

    const data = new FormData(form);
    data.set("companyId", String(companyId));

    setError(null);
    startTransition(async () => {
      if (mode === "find") {
        if (!person) { setError("Select a person"); return; }
        data.set("personId", String(person.id));
        const result = await addContact(data);
        if (result?.error) { setError(result.error); return; }
      } else {
        const result = await createPersonAndLink(data);
        if (result?.error) { setError(result.error); return; }
      }
      router.refresh();
      handleClose();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add contact</DialogTitle>
        </DialogHeader>

        <div className="flex gap-0.5 p-[3px] mb-4 rounded-[var(--ui-radius-control)] bg-[var(--ui-surface-muted)]">
          <button
            type="button"
            onClick={() => setMode("find")}
            className={`flex-1 min-h-11 sm:min-h-9 rounded-[var(--ui-radius-control)] text-sm font-medium transition-colors ${
              mode === "find"
                ? "bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-[var(--ui-shadow-raised)]"
                : "text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]"
            }`}
          >
            Existing person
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
            New person
          </button>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          {mode === "find" ? (
            <FormField label="Search people" required>
              <EntitySearch
                endpoint="/api/search/persons"
                placeholder="Name, email..."
                value={person}
                onChange={setPerson}
              />
            </FormField>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="First name">
                  <Input name="firstName" placeholder="Jane" autoFocus />
                </FormField>
                <FormField label="Last name">
                  <Input name="lastName" placeholder="Smith" />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Email">
                  <Input name="email" type="email" placeholder="bela@ceg.hu" />
                </FormField>
                <FormField label="Phone">
                  <Input name="phone" placeholder="+36 30..." />
                </FormField>
              </div>
            </>
          )}

          <FormField label="Role">
            <Input name="role" placeholder="e.g. Engineer, Manager..." />
          </FormField>

          {error && <p role="alert" style={{ color: "var(--ui-danger-text)" }} className="text-sm">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isPending}
            >
              {isPending ? "Saving..." : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
