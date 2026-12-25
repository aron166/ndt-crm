"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createCompany } from "@/app/actions/companies";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { COMPANY_ATTR_DEFS } from "@/lib/companies/attributes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/FormField";
import { useBusy } from "@/lib/use-busy";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function CreateCompanyModal({ open, onClose }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useBusy();
  const [error, setError] = useState<string | null>(null);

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
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New company</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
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

          {error && <div style={{ fontSize: 14, color: "var(--ui-danger-text)", padding: "6px 10px", background: "var(--ui-danger-surface)", borderRadius: "var(--ui-radius-control)" }}>{error}</div>}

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
