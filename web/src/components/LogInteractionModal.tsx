"use client";

import { useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { logInteraction } from "@/app/actions/interactions";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

const TYPES = [
  { value: "call",       label: "Phone call" },
  { value: "email",      label: "Email" },
  { value: "meeting",    label: "Meeting" },
  { value: "site_visit", label: "Site visit" },
  { value: "note",       label: "Note" },
];

const DIRECTIONS = [
  { value: "outbound", label: "Outbound (we called)" },
  { value: "inbound", label: "Inbound (they called)" },
];

interface LogInteractionModalProps {
  open: boolean;
  onClose: () => void;
  companyId?: number | null;
  personId?: number | null;
  companyName?: string;
  personName?: string;
  /** Pre-select the interaction type (e.g. derived from a completed task's type). */
  defaultType?: string;
  /** Words already written on the page. */
  defaultNotes?: string;
  /** Saved, before it closes. */
  onSaved?: () => void;
}

function nowLocalIso() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function LogInteractionModal({
  open,
  onClose,
  companyId,
  personId,
  companyName,
  personName,
  defaultType,
  defaultNotes,
  onSaved,
}: LogInteractionModalProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));
  const [type, setType] = useState(defaultType ?? "call");
  const [direction, setDirection] = useState("outbound");

  function handleClose() {
    setError(null);
    setType(defaultType ?? "call");
    setDirection("outbound");
    onClose();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;

    const data = new FormData(form);
    data.set("type", type);
    data.set("direction", direction);
    if (companyId) data.set("companyId", String(companyId));
    if (personId) data.set("personId", String(personId));

    setError(null);
    startTransition(async () => {
      const result = await logInteraction(data);
      if (result?.error) {
        setError(result.error);
      } else {
        onSaved?.();
        handleClose();
      }
    });
  }

  const contextLabel = personName
    ? `${personName}${companyName ? `, ${companyName}` : ""}`
    : companyName;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !isPending && handleClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log interaction</DialogTitle>
          {contextLabel && (
            <p className="text-sm text-[var(--ui-text-muted)]">{contextLabel}</p>
          )}
        </DialogHeader>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Type" required>
              <Select items={TYPES} value={type} onValueChange={(v) => v && setType(v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Direction">
              <Select
                items={DIRECTIONS}
                value={direction}
                onValueChange={(v) => v && setDirection(v)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIRECTIONS.map((d) => (
                    <SelectItem key={d.value} value={d.value}>
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <FormField label="Note" required>
            <Textarea
              name="notes"
              defaultValue={defaultNotes}
              placeholder="What was said? What is the next step?"
              rows={4}
              required
              autoFocus
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Outcome / status">
              <Input
                name="outcome"
                placeholder="e.g. will call back, interested..."
              />
            </FormField>

            <FormField label="Time" required>
              <Input
                type="datetime-local"
                name="occurredAt"
                defaultValue={nowLocalIso()}
                required
              />
            </FormField>
          </div>

          <FormField label="Campaign (optional)">
            <Input name="campaign" placeholder="e.g. BirdsView Q3" />
          </FormField>

          <FormError>{error}</FormError>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isPending}
            >
              {isPending ? "Saving..." : "Log"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
