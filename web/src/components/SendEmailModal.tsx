"use client";

import { useRef, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { sendCrmEmail } from "@/app/actions/email";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

interface SendEmailModalProps {
  open: boolean;
  onClose: () => void;
  companyId?: number | null;
  personId?: number | null;
  defaultTo?: string;
  contextLabel?: string;
}

export function SendEmailModal({
  open, onClose, companyId, personId, defaultTo, contextLabel,
}: SendEmailModalProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function handleClose() {
    setError(null);
    onClose();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;
    const fd = new FormData(form);
    setError(null);
    startTransition(async () => {
      const res = await sendCrmEmail({
        to: (fd.get("to") as string) ?? "",
        subject: (fd.get("subject") as string) ?? "",
        text: (fd.get("text") as string) ?? "",
        companyId: companyId ?? null,
        personId: personId ?? null,
      });
      if (res?.error) { setError(res.error); return; }
      handleClose();
      formRef.current?.reset();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !isPending && handleClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send email</DialogTitle>
          {contextLabel && <p className="text-sm text-[var(--ui-text-muted)]">{contextLabel}</p>}
        </DialogHeader>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Recipient" required>
            <Input name="to" type="email" defaultValue={defaultTo ?? ""} placeholder="nev@ceg.hu" required autoFocus={!defaultTo} />
          </FormField>
          <FormField label="Subject" required>
            <Input name="subject" placeholder="Subject" required autoFocus={!!defaultTo} />
          </FormField>
          <FormField label="Message" required>
            <Textarea name="text" rows={8} placeholder="Write your message..." required />
          </FormField>

          <FormError>{error}</FormError>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>Cancel</Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Sending..." : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
