"use client";

import { useState } from "react";
import { saveSalesRules } from "@/app/actions/sales-setup";
import { FormEnd, type FormResult } from "@/components/frame/FormEnd";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import type { SalesRules } from "@/lib/sales-rules";
import { useBusy } from "@/lib/use-busy";
import s from "./sales.module.css";

/** Each rule reads as the sentence it is. */
export function SalesRulesForm({ initial }: { initial: SalesRules }) {
  const [msg, setMsg] = useState<FormResult>(null);
  const [pending, start] = useBusy();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const n = (key: string) => { const v = String(fd.get(key) ?? "").trim(); return v === "" ? NaN : Number(v); };
    setMsg(null);
    start(async () => {
      try {
        const res = await saveSalesRules({
          firstCallHours: n("firstCallHours"), offerDays: n("offerDays"), paymentDays: n("paymentDays"),
          followUpDays: String(fd.get("followUpDays") ?? "").split(/[\s,;]+/).filter(Boolean).map(Number), deciderBeforeOffer: fd.get("deciderBeforeOffer") === "on",
        });
        setMsg("error" in res ? { error: res.error } : { saved: true });
      } catch { setMsg({ error: "Could not save. Try again." }); }
    });
  }
  const rule = (before: string, name: keyof SalesRules, unit: string, value = String(initial[name])) => (
    <label className={s.rule}><span>{before}</span><input name={name} className="input-ds" inputMode={name === "followUpDays" ? undefined : "numeric"} autoComplete="off" required defaultValue={value} /><span>{unit}</span></label>
  );

  return (
    <form onSubmit={submit} onChange={() => setMsg(null)} className={s.form}>
      <Section title="Deadlines">
        <div className={s.rules}>
          {rule("Call a new enquiry within", "firstCallHours", "working hours")}
          {rule("Send a requested offer within", "offerDays", "working days")}
          {rule("Call about a sent offer on day", "followUpDays", "after sending", initial.followUpDays.join(", "))}
          {rule("An invoice is due in", "paymentDays", "days")}
        </div>
        <p className={f.hint}>A change counts from now on. Tasks that are there already keep their dates.</p>
      </Section>
      <Section title="Before an offer">
        <label className={f.check}><input type="checkbox" name="deciderBeforeOffer" defaultChecked={initial.deciderBeforeOffer} /><span>For a company, somebody has to be marked “Decides”<small>Your own fields below can be needed too. A demo offer never waits for any of this.</small></span></label>
        <div className={`${f.form} ${s.end}`}><FormEnd result={msg} pending={pending} /></div>
      </Section>
    </form>
  );
}
