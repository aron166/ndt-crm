"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { openOpportunityAction } from "@/app/actions/opportunities";
import { EntitySearch } from "@/components/EntitySearch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/input";
import { useBusy } from "@/lib/use-busy";

interface Pick { id: number; name: string }

/** Opened from a company (choose who it is with) or from a person (choose for which company, or none). */
export function NewOpportunity({ company, person, people = [], companies = [] }: { company?: Pick; person?: Pick; people?: Pick[]; companies?: Pick[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<{ id: number; label: string } | null>(null);
  const close = () => { setOpen(false); setError(null); setSearching(false); setFound(null); };

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const v = (k: string) => String(fd.get(k) ?? "").trim();
    const id = (k: string) => (v(k) ? Number(v(k)) : null);
    if (!v("due")) { setError("Give the next step a date"); return; }
    if (searching && !found) { setError("Choose the person, or go back to the list"); return; }
    setError(null);
    start(async () => {
      try {
        const res = await openOpportunityAction({
          title: v("title"), companyId: company?.id ?? id("companyId"), personId: person?.id ?? (searching ? found!.id : id("personId")),
          role: v("role") === "decides" ? "decides" : "asked", value: v("value") ? Number(v("value")) : null, nextAction: v("next"), nextDue: new Date(v("due")).toISOString(),
        });
        if ("error" in res) { setError(res.error); return; }
        close();
        router.push(`/leads/${res.leadId}`);
      } catch { setError("Could not save. Try again."); }
    });
  }

  return (
    <>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}><Plus aria-hidden /><span>New opportunity</span></button>
      <Dialog open={open} onOpenChange={(o) => !o && !pending && close()}>
        <DialogContent className="sm:max-w-lg max-h-[85dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>New opportunity with {(company ?? person)!.name}</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <FormField label="What is it about" required><Input name="title" required maxLength={200} autoFocus autoComplete="off" /></FormField>
            {company && (
              <FormField label="Main contact">
                {searching ? <EntitySearch endpoint="/api/search/persons" placeholder="Search by name or email" value={found} onChange={setFound} /> : (
                  <select name="personId" className="input-ds" defaultValue={people[0]?.id ?? ""}>
                    {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    <option value="">Not known yet</option>
                  </select>
                )}
                <Button type="button" variant="ghost" onClick={() => { setSearching(!searching); setFound(null); }}>{searching ? "Back to the list" : "Somebody else"}</Button>
              </FormField>
            )}
            {person && (
              <FormField label="For which company">
                <select name="companyId" className="input-ds" defaultValue={companies[0]?.id ?? ""}>
                  {companies.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  <option value="">None, for themselves</option>
                </select>
              </FormField>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="This person">
                <select name="role" className="input-ds" defaultValue="asked"><option value="asked">Asked</option><option value="decides">Decides</option></select>
              </FormField>
              <FormField label="Value (Ft), if you know it"><Input name="value" type="number" min={0} inputMode="numeric" /></FormField>
              <FormField label="Next step" required><Input name="next" required maxLength={500} placeholder="e.g. Call about the drawings" autoComplete="off" /></FormField>
              <FormField label="Due" required><Input name="due" type="datetime-local" required /></FormField>
            </div>
            {error && <p role="alert" className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Open it"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
