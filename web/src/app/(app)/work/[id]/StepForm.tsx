"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { WorkStep } from "@/app/actions/work";
import s from "../../leads/[id]/v2/lead2.module.css";

export type Asks = "start" | "invoice" | "cancel" | "date" | "note";

const TITLE: Record<Asks, string> = { start: "Equipment handed over", invoice: "Invoice sent", cancel: "Cancel the job", date: "Change the date", note: "Add a note" };
const DAY: Partial<Record<Asks, string>> = { start: "When does it come back?", invoice: "Payment due", date: "New date" };
const TEXT: Partial<Record<Asks, string>> = { cancel: "Why is it cancelled?", note: "Note" };
const SAVE: Record<Asks, string> = { start: "Save", invoice: "Save", cancel: "Cancel the job", date: "Save", note: "Save the note" };

/** A calendar day in Budapest, the way a date field wants it. */
const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(d);

/** The one thing a step has to ask before it is saved. */
export function StepForm({ asks, due, paymentDays, pending, onSave, onCancel }: { asks: Asks; due: Date | null; paymentDays: number; pending: boolean; onSave: (s: WorkStep) => void; onCancel: () => void }) {
  const [day, setDay] = useState(() => (asks === "invoice" ? dayOf(new Date(Date.now() + paymentDays * 86_400_000)) : asks === "date" && due ? dayOf(due) : ""));
  const [text, setText] = useState("");
  const ready = (!DAY[asks] || day !== "") && ((!TEXT[asks] && asks !== "invoice") || text.trim().length >= (asks === "cancel" ? 3 : 1));

  function save() {
    switch (asks) {
      case "start": return onSave({ do: "start", back: day });
      case "invoice": return onSave({ do: "invoice", number: text, due: day });
      case "cancel": return onSave({ do: "cancel", reason: text });
      case "date": return onSave({ do: "date", due: day });
      case "note": return onSave({ do: "note", note: text });
    }
  }

  return (
    <form className={s.offerForm} aria-label={TITLE[asks]} onSubmit={(e) => { e.preventDefault(); if (ready && !pending) save(); }}>
      <h2 className={s.h2}>{TITLE[asks]}</h2>
      {asks === "invoice" && <label className={s.field}>Invoice number<Input autoFocus required autoComplete="off" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} /></label>}
      {TEXT[asks] && <label className={s.field}>{TEXT[asks]}<Textarea autoFocus required rows={3} maxLength={asks === "cancel" ? 500 : 2000} value={text} onChange={(e) => setText(e.target.value)} /></label>}
      {DAY[asks] && <label className={s.field}>{DAY[asks]}<Input type="date" required autoFocus={asks !== "invoice"} min={asks === "invoice" ? undefined : dayOf(new Date())} value={day} onChange={(e) => setDay(e.target.value)} /></label>}
      <div className={s.formEnd}>
        <Button type="submit" size="lg" className={s.grow} disabled={pending || !ready}>{pending ? "Saving…" : SAVE[asks]}</Button>
        <Button type="button" size="lg" variant="outline" disabled={pending} onClick={onCancel}>Back</Button>
      </div>
    </form>
  );
}
