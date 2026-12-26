"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createPerson } from "@/app/actions/persons";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function CreatePersonModal({ open, onClose }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data = {
      firstName:   fd.get("firstName") as string,
      lastName:    fd.get("lastName") as string,
      email:       fd.get("email") as string,
      phone:       fd.get("phone") as string,
      linkedinUrl: fd.get("linkedinUrl") as string,
      notes:       fd.get("notes") as string,
    };
    setError(null);
    startTransition(async () => {
      const res = await createPerson(data);
      if (res.error) { setError(res.error); return; }
      onClose();
      if (res.id) router.push(`/persons/${res.id}`);
      else router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New person</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
            <FormField label="Last name" required>
              <Input name="lastName" placeholder="Smith" required autoFocus />
            </FormField>
            <FormField label="First name" required>
              <Input name="firstName" placeholder="Jane" required />
            </FormField>
            <FormField label="Email">
              <Input name="email" placeholder="kovacs.bela@ceg.hu" type="email" />
            </FormField>
            <FormField label="Phone">
              <Input name="phone" placeholder="+36 30 123 4567" type="tel" />
            </FormField>
            <FormField label="LinkedIn URL" full>
              <Input name="linkedinUrl" placeholder="https://linkedin.com/in/..." type="url" />
            </FormField>
            <FormField label="Note" full>
              <Textarea name="notes" rows={2} />
            </FormField>
          </div>

          <FormError>{error}</FormError>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Create person"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
