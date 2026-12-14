"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createLead } from "@/app/actions/leads";
import { MANUAL_LEAD_SOURCES } from "@/lib/leads/schema";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/ui/FormField";

// Hungarian copy is PROPOSAL until Áron approves.
const SOURCE_LABEL: Record<(typeof MANUAL_LEAD_SOURCES)[number], string> = {
  telefon: "Telefon", "e-mail": "E-mail", személyes: "Személyes", egyéb: "Egyéb",
};

/** "Új lead": a user records a lead by hand (e.g. a phone call), then lands on the lead's page. */
export function CreateLeadButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dupe, setDupe] = useState<{ leadId: number; duplicateOf: number } | null>(null);

  function close() { setOpen(false); setError(null); setDupe(null); }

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
        setError("A mentés nem sikerült, próbáld újra."); return;
      }
      if ("error" in res) { setError(res.error ?? "Hiba"); return; }
      // A known phone or email: saved anyway (as the intake does), but say so before leaving.
      if (res.duplicateOf != null) { setDupe({ leadId: res.leadId, duplicateOf: res.duplicateOf }); return; }
      close();
      router.push(`/leads/${res.leadId}`);
    });
  }

  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>+ Új lead</Button>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-lg max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Új lead</DialogTitle>
          </DialogHeader>
          {dupe ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div role="status" style={{ fontSize: 14, padding: "8px 10px", background: "var(--ui-hover)", borderRadius: "var(--ui-radius-control)" }}>
                Mentve. Ezzel a telefonszámmal vagy e-mail-címmel már van lead.
              </div>
              <DialogFooter>
                <Link href={`/leads/${dupe.duplicateOf}`} className="btn" onClick={close}>A korábbi lead megnyitása</Link>
                <Link href={`/leads/${dupe.leadId}`} className="btn primary" onClick={close}>Az új lead megnyitása</Link>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: 12 }}>
                <FormField label="Név" required full>
                  <Input name="name" required autoFocus autoComplete="off" />
                </FormField>
                <FormField label="Telefon">
                  <Input name="phone" type="tel" inputMode="tel" placeholder="+36 30 123 4567" />
                </FormField>
                <FormField label="E-mail">
                  <Input name="email" type="email" inputMode="email" />
                </FormField>
                <p style={{ gridColumn: "1 / -1", fontSize: 14, color: "var(--ui-text-muted)", marginTop: -6 }}>
                  Telefonszám vagy e-mail-cím közül legalább az egyik kell.
                </p>
                <FormField label="Cég">
                  <Input name="company" />
                </FormField>
                <FormField label="Forrás">
                  <select name="source" defaultValue="telefon" className="input-ds">
                    {MANUAL_LEAD_SOURCES.map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
                  </select>
                </FormField>
                <FormField label="Megjegyzés vagy tárgy" full>
                  <Textarea name="note" rows={2} />
                </FormField>
              </div>

              {error && <div role="alert" style={{ fontSize: 14, color: "var(--ui-danger-text)", padding: "6px 10px", background: "var(--ui-danger-surface)", borderRadius: "var(--ui-radius-control)" }}>{error}</div>}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={close} disabled={pending}>Mégse</Button>
                <Button type="submit" disabled={pending}>{pending ? "Mentés..." : "Lead létrehozása"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
