"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveNextStepAction } from "@/app/actions/next-steps";
import { useTaskCompletion } from "@/components/useTaskCompletion";
import { Button } from "@/components/ui/button";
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
  const due = step?.due ? dueLabel(new Date(step.due), now) : null;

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

  return (
    <section className={s.box} aria-label="Next step with this customer">
      {logModal}
      {form ? (
        <form key={form} onSubmit={save} className={s.form}>
          <h2 className={s.h2}>{form === "after" ? "Done. What comes next?" : form === "change" ? "Change the next step" : "Next step"}</h2>
          <div className={s.fields}>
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
          </div>
          {error && <p role="alert" className={s.error}>{error}</p>}
          <div className={s.actions}>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => { setForm(null); setError(null); }}>{form === "after" ? "Nothing for now" : "Cancel"}</Button>
          </div>
        </form>
      ) : (
        <div className={s.row}>
          <div className={s.main}>
            <h2 className={s.k}>Next step</h2>
            {step ? (
              <>
                <p className={s.what}>{en(step.title)}</p>
                <p className={s.sub}>
                  <span className={due?.late ? s.late : undefined}>{due?.text ?? "no date"}</span>
                  {step.owner && <span>{step.owner}</span>}
                </p>
              </>
            ) : <p className={s.none}>{busy ? "What is open with them has its own next step." : "None. Set one, so this customer is not forgotten."}</p>}
            {error && <p role="alert" className={s.error}>{error}</p>}
          </div>
          <div className={s.actions}>
            {step && <Button type="button" disabled={pending} onClick={() => done(step)}>Done</Button>}
            {step ? <Button type="button" variant="outline" disabled={pending} onClick={() => setForm("change")}>Change</Button>
              : <Button type="button" variant={busy ? "outline" : "default"} onClick={() => setForm("new")}>Set a next step</Button>}
          </div>
        </div>
      )}
      {!form && steps.length > 1 && (
        <ul className={s.after} aria-label="After that">
          {steps.slice(1).map((x) => (
            <li key={x.id}>
              <span>{en(x.title)}</span>
              <span className={s.sub}>{x.due ? dueLabel(new Date(x.due), now).text : "no date"}</span>
              <button type="button" className={s.tick} disabled={pending} aria-label={`Done: ${en(x.title)}`} onClick={() => done(x)}>Done</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
