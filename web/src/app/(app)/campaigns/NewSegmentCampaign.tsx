"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { createCampaign } from "@/app/actions/campaigns";
import { Field } from "@/components/frame/Field";
import { FormEnd } from "@/components/frame/FormEnd";
import f from "@/components/frame/form.module.css";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** The older kind of campaign: its list of companies is a saved segment. */
export function NewSegmentCampaign({ senders }: { senders: { id: number; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (key: string) => String(fd.get(key) ?? "").trim();
    setError(null);
    start(async () => {
      const res = await createCampaign({
        name: text("name"), description: text("description"), slug: text("slug") || undefined,
        senderUserId: text("sender") ? Number(text("sender")) : null, currentWave: text("wave") ? Number(text("wave")) : null,
      });
      if (res?.error) return setError(res.error);
      setOpen(false);
      if (res?.id) router.push(`/marketing/campaigns/${res.id}`);
      else router.refresh();
    });
  }

  return (
    <>
      <button type="button" className="btn" onClick={() => { setError(null); setOpen(true); }}><Users aria-hidden />New by segment</button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader><DialogTitle>New campaign by segment</DialogTitle></DialogHeader>
          <form onSubmit={submit} className={f.form}>
            <Field label="Name"><input name="name" className="input-ds" placeholder="e.g. Spring outreach" required autoFocus autoComplete="off" /></Field>
            <Field label="Description, optional"><textarea name="description" className="input-ds" rows={3} /></Field>
            <Field label="Key, optional" hint="Goes on every cold email of the campaign. Left empty, it is made from the name."><input name="slug" className="input-ds" autoComplete="off" /></Field>
            <div className={f.grid}>
              <Field label="Sender"><select name="sender" className="input-ds" defaultValue=""><option value="">No sender yet</option>{senders.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
              <Field label="Wave, optional"><input name="wave" type="number" min={1} max={52} className="input-ds" /></Field>
            </div>
            <FormEnd result={error ? { error } : null} pending={pending} busy="Creating..." label="Create"><button type="button" className="btn" disabled={pending} onClick={() => setOpen(false)}>Cancel</button></FormEnd>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
