"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { updateCampaign } from "@/app/actions/campaigns";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function EditCampaign({ id, name: nameNow, description: aboutNow }: { id: number; name: string; description: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(nameNow);
  const [description, setDescription] = useState(aboutNow ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    run(async () => {
      const res = await updateCampaign(id, { name, description });
      if (res?.error) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}><Pencil aria-hidden />Edit</button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit campaign</DialogTitle></DialogHeader>
          <form onSubmit={save} className={f.form}>
            <Field label="Name"><input className="input-ds" value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
            <Field label="Description"><textarea className="input-ds" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} /></Field>
            {error && <p className={f.error} role="alert">{error}</p>}
            <div className={f.actions}>
              <button type="submit" className="btn primary" disabled={busy}>Save</button>
              <button type="button" className="btn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
