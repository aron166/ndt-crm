"use client";

import { useState } from "react";
import { saveSalesRules } from "@/app/actions/sales-setup";
import { Button } from "@/components/ui/button";
import k from "@/components/astryx/page.module.css";
import type { SalesRules } from "@/lib/sales-rules";
import { useBusy } from "@/lib/use-busy";
import s from "./sales.module.css";

/** Each rule reads as the sentence it is. */
export function SalesRulesForm({ initial }: { initial: SalesRules }) {
  const [msg, setMsg] = useState<{ error: string } | { saved: true } | null>(null);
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
  const num = (name: keyof SalesRules) => <input name={name} className={`input-ds ${s.num}`} inputMode="numeric" autoComplete="off" required defaultValue={String(initial[name])} />;

  return (
    <form onSubmit={submit} onChange={() => setMsg(null)} className={s.form}>
      <h2 className={k.h2}>Deadlines</h2>
      <label className={s.rule}><span>Call a new enquiry within</span>{num("firstCallHours")}<span>working hours</span></label>
      <label className={s.rule}><span>Send a requested offer within</span>{num("offerDays")}<span>working days</span></label>
      <label className={s.rule}>
        <span>Call about a sent offer on day</span>
        <input name="followUpDays" className={`input-ds ${s.days}`} autoComplete="off" required defaultValue={initial.followUpDays.join(", ")} />
      </label>
      <label className={s.rule}><span>An invoice is due in</span>{num("paymentDays")}<span>days</span></label>
      <p className={k.muted}>A change counts from now on. Tasks that are there already keep their dates.</p>
      <h2 className={k.h2}>Before an offer</h2>
      <label className={s.check}><input type="checkbox" name="deciderBeforeOffer" defaultChecked={initial.deciderBeforeOffer} /><span>For a company, somebody has to be marked “Decides”</span></label>
      <p className={k.muted}>Your own fields below can be needed too. A demo offer never waits for any of this.</p>
      {msg && "error" in msg && <p className={k.error} role="alert">{msg.error}</p>}
      <div className={s.end}>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {msg && "saved" in msg && <span className={k.muted} role="status">Saved.</span>}
      </div>
    </form>
  );
}
