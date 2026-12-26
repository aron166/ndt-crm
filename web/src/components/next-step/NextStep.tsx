"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveNextStepAction } from "@/app/actions/next-steps";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { StepLine } from "@/components/customer/StepLine";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/input";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import { STEP_TYPE_LABEL, STEP_TYPES } from "@/lib/next-step-types";
import type { NextStepInput, NextStepRow, StepOf } from "@/lib/next-steps";
import { useBusy } from "@/lib/use-busy";
import s from "./next-step.module.css";

const KEYS = ["title", "type", "day", "ownerId"] as const;
const dayIn = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(d);

export interface NextStepProps {
  of: StepOf;
  /** The customer, as the page calls them. */
  name: string;
  steps: (Omit<NextStepRow, "due"> & { due: string | Date | null })[];
  users: { id: number; name: string }[];
  me: number | null;
  /** Something is open here already, and that has its own next step. */
  busy?: boolean;
}

/** What we do next with this customer, who does it and when. Done asks for the one after it. */
export function NextStep({ of, name, steps, users, me, busy }: NextStepProps) {
  const router = useRouter();
  const [form, setForm] = useState<"new" | "change" | "after" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const { complete, logModal } = useTaskCompletion();
  const [now] = useState(() => new Date());
  const step = steps[0];

  /** What the form opens with; on a change only what differs from it is sent. */
  const start0 = form === "change" && step
    ? { title: en(step.title), type: STEP_TYPES.find((t) => t === step.type) ?? "internal", day: step.due ? dayIn(new Date(step.due)) : "", ownerId: String(step.ownerId ?? me ?? "") }
    : { title: "", type: "call", day: "", ownerId: String(me ?? "") };

  function done(step: NextStepProps["steps"][number]) {
    setError(null);
    start(async () => {
      const names = "companyId" in of ? { companyName: name } : { personName: name };
      const res = await complete({ id: step.id, title: step.title, type: step.type, companyId: step.companyId, personId: step.personId, ...names });
      if (res && "error" in res) { setError(res.error ?? "Could not save. Try again."); return; }
      if (steps.length === 1) setForm("after");
    });
  }

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const typed = { title: "", type: "", day: "", ownerId: "" };
    for (const k of KEYS) typed[k] = String(fd.get(k) ?? "").trim();
    const change = form === "change" ? step : null;
    const sent = Object.fromEntries(KEYS.filter((k) => !change || typed[k] !== start0[k] || (k === "ownerId" && change.ownerId == null)).map((k) => [k, k === "ownerId" ? Number(typed[k]) : typed[k]])) as Partial<NextStepInput>;
    if (Object.keys(sent).length === 0) { setForm(null); return; }
    setError(null);
    start(async () => {
      try {
        const res = await saveNextStepAction(of, sent, change?.id ?? null);
        if ("error" in res) { setError(res.error); return; }
        setForm(null);
        router.refresh();
      } catch { setError("Could not save. Try again."); }
    });
  }

  const close = () => { setForm(null); setError(null); };
  const [next, ...later] = steps;
  return (
    <div className={s.step}>
      {logModal}
      <StepLine what={next ? en(next.title) : busy ? "On what is open below" : null} due={next?.due ?? null} more={next?.owner}>
        {next && <button type="button" className="btn sm" disabled={pending} onClick={() => done(next)}>Done</button>}
        <button type="button" className="btn sm" disabled={pending} aria-label={next ? undefined : "Set a next step"} onClick={() => setForm(next ? "change" : "new")}>{next ? "Change" : "Set"}</button>
      </StepLine>
      {error && !form && <p role="alert" className={s.error}>{error}</p>}
      {later.length > 0 && (
        <ul className={s.later} aria-label="After that">
          {later.map((x) => (
            <li key={x.id}>
              <span>{en(x.title)}</span>
              <span className={s.when}>{x.due ? dueLabel(new Date(x.due), now).text : "no date"}</span>
              <button type="button" className="btn-text" disabled={pending} aria-label={`Done: ${en(x.title)}`} onClick={() => done(x)}>Done</button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={form !== null} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form === "after" ? "Done. What comes next?" : form === "change" ? "Change the next step" : "Next step"}</DialogTitle></DialogHeader>
          <form key={form} onSubmit={save} className={s.form}>
            <FormField label="What" required><Input name="title" required maxLength={200} autoFocus autoComplete="off" defaultValue={start0.title} placeholder="e.g. Ask about the spring projects" /></FormField>
            <FormField label="How" required>
              <select name="type" className="input-ds" defaultValue={start0.type}>
                {STEP_TYPES.map((t) => <option key={t} value={t}>{STEP_TYPE_LABEL[t]}</option>)}
              </select>
            </FormField>
            <FormField label="When" required><Input name="day" type="date" required defaultValue={start0.day} /></FormField>
            <FormField label="Who" required>
              <select name="ownerId" className="input-ds" required defaultValue={start0.ownerId}>
                {me == null && <option value="">Choose</option>}
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </FormField>
            {error && <p role="alert" className={s.wrong}>{error}</p>}
            <DialogFooter>
              <button type="button" className="btn" disabled={pending} onClick={close}>{form === "after" ? "Nothing for now" : "Cancel"}</button>
              <button type="submit" className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
