"use client";

import { useState } from "react";
import { saveSenderProfile } from "@/app/actions/sender-profile";
import { Field } from "@/components/frame/Field";
import { FormEnd, type FormResult } from "@/components/frame/FormEnd";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

export function SenderProfileForm({ name: n0, phone: p0 }: { name: string; phone: string }) {
  const [name, setName] = useState(n0);
  const [phone, setPhone] = useState(p0);
  const [msg, setMsg] = useState<FormResult>(null);
  const [pending, start] = useBusy(() => setMsg({ error: NOT_SAVED }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveSenderProfile({ name, phone });
      setMsg("error" in res && res.error ? { error: res.error } : { saved: true });
    });
  }

  return (
    <form onSubmit={submit} className={f.form}>
      <div className={f.grid}>
        <Field label="Sender name"><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="name" className="input-ds" /></Field>
        <Field label="Phone number"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+36 30 123 4567" inputMode="tel" autoComplete="tel" className="input-ds" /></Field>
      </div>
      <FormEnd result={msg} pending={pending} disabled={!name.trim()} />
    </form>
  );
}
