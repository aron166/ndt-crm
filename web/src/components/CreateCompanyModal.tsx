"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createCompany } from "@/app/actions/companies";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { COMPANY_ATTR_DEFS } from "@/lib/companies/attributes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function CreateCompanyModal({ open, onClose }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy(() => setError(NOT_SAVED));

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data = {
      name:        fd.get("name") as string,
      vatNumber:   fd.get("vatNumber") as string,
      status:      fd.get("status") as string,
      accountType: fd.get("accountType") as string,
      city:        fd.get("city") as string,
      county:      fd.get("county") as string,
      address:     fd.get("address") as string,
      zipCode:     fd.get("zipCode") as string,
      website:     fd.get("website") as string,
    };
    setError(null);
    startTransition(async () => {
      const res = await createCompany(data);
      if (res.error) { setError(res.error); return; }
      onClose();
      if (res.id) router.push(`/companies/${res.id}`);
      else router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New company</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
            <FormField label="Company name" required full>
              <Input name="name" placeholder="e.g. ACÉLHIDAK KFT." required autoFocus />
            </FormField>
            <FormField label="Tax number">
              <Input name="vatNumber" placeholder="12345678-2-01" />
            </FormField>
            <FormField label="Website">
              <Input name="website" placeholder="https://..." type="url" />
            </FormField>
            <FormField label="Status">
              <select name="status" className="input-ds">
                {COMPANY_ATTR_DEFS.status.options!.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
              </select>
            </FormField>
            <FormField label="Account type">
              <select name="accountType" className="input-ds">
                <option value="">-</option>
                {COMPANY_ATTR_DEFS.account_type.options!.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
              </select>
            </FormField>
            <FormField label="Town">
              <Input name="city" placeholder="Budapest" />
            </FormField>
            <FormField label="County">
              <Input name="county" placeholder="Pest vármegye" />
            </FormField>
            <FormField label="Address" full>
              <Input name="address" placeholder="Fő utca 1." />
            </FormField>
          </div>

          <FormError>{error}</FormError>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Create company"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
