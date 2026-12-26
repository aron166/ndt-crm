"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createLead } from "@/app/actions/leads";
import { MANUAL_LEAD_SOURCES } from "@/lib/leads/schema";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormError } from "@/components/ui/FormError";
import { FormField } from "@/components/ui/FormField";
import { useBusy } from "@/lib/use-busy";

const SOURCE_LABEL: Record<(typeof MANUAL_LEAD_SOURCES)[number], string> = {
  telefon: "Phone", "e-mail": "Email", személyes: "In person", egyéb: "Other",
};

export function CreateLeadButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}><Plus aria-hidden />New opportunity</button>
      <CreateLeadDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** "New opportunity": a user records a lead by hand (e.g. a phone call), then lands on the lead's page. */
export function CreateLeadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [dupe, setDupe] = useState<{ leadId: number; duplicateOf: number } | null>(null);

  function close() { onClose(); setError(null); setDupe(null); }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => (fd.get(k) as string | null) ?? "";
    setError(null);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof createLead>>;
      try {
        res = await createLead({
          name: s("name"), phone: s("phone"), email: s("email"), company: s("company"),
          source: s("source") as (typeof MANUAL_LEAD_SOURCES)[number], note: s("note"),
        });
      } catch {
        // Keep the dialog and what was typed: a dropped connection must not lose the lead.
        setError("Saving failed, try again."); return;
      }
      if ("error" in res) { setError(res.error ?? "Error"); return; }
      // A known phone or email: saved anyway (as the intake does), but say so before leaving.
      if (res.duplicateOf != null) { setDupe({ leadId: res.leadId, duplicateOf: res.duplicateOf }); return; }
      close();
      router.push(`/leads/${res.leadId}`);
    });
  }

  return (
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New opportunity</DialogTitle>
          </DialogHeader>
          {dupe ? (
            <div className="grid gap-4">
              <p role="status">
                Saved. There is an earlier one with this phone number or email.
              </p>
              <DialogFooter>
                <Link href={`/leads/${dupe.duplicateOf}`} className="btn" onClick={close}>Open the earlier one</Link>
                <Link href={`/leads/${dupe.leadId}`} className="btn primary" onClick={close}>Open the new one</Link>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="grid gap-4">
              <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
                <FormField label="Name" required full>
                  <Input name="name" required autoFocus autoComplete="off" />
                </FormField>
                <FormField label="Phone">
                  <Input name="phone" type="tel" inputMode="tel" placeholder="+36 30 123 4567" />
                </FormField>
                <FormField label="Email">
                  <Input name="email" type="email" inputMode="email" />
                </FormField>
                <p className="-mt-2 text-[var(--ui-text-muted)] sm:col-span-2">
                  A phone number or an email is needed.
                </p>
                <FormField label="Company" hint="Empty for a private person.">
                  <Input name="company" />
                </FormField>
                <FormField label="Source">
                  <select name="source" defaultValue="telefon" className="input-ds">
                    {MANUAL_LEAD_SOURCES.map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
                  </select>
                </FormField>
                <FormField label="Note or subject" full>
                  <Textarea name="note" rows={2} className="min-h-16" />
                </FormField>
              </div>

              <FormError>{error}</FormError>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancel</Button>
                <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Create"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
  );
}
