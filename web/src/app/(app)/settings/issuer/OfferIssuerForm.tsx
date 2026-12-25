"use client";

import { useState } from "react";
import { saveOfferIssuer } from "@/app/actions/offer-issuer";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { useBusy } from "@/lib/use-busy";

type Vals = Parameters<typeof saveOfferIssuer>[0];
type Key = keyof Vals;

const GROUPS: { title: string; fields: { key: Key; label: string; type?: string; inputMode?: "tel" }[] }[] = [
  {
    title: "Brand",
    fields: [
      { key: "brand", label: "Brand name" },
      { key: "website", label: "Website" },
      { key: "email", label: "Email", type: "email" },
      { key: "phone", label: "Phone number", inputMode: "tel" },
    ],
  },
  {
    title: "Company details",
    fields: [
      { key: "legalName", label: "Company name" },
      { key: "address", label: "Registered address" },
      { key: "taxNumber", label: "Tax number" },
      { key: "companyRegNo", label: "Company registration number" },
      { key: "bankAccount", label: "Bank account" },
    ],
  },
];

export function OfferIssuerForm({ initial }: { initial: Vals }) {
  const [vals, setVals] = useState<Vals>(initial);
  const [msg, setMsg] = useState<{ error?: string; saved?: true } | null>(null);
  const [pending, start] = useBusy();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveOfferIssuer(vals);
      setMsg("error" in res && res.error ? { error: res.error } : { saved: true });
    });
  }

  return (
    <form onSubmit={submit} className={s.form}>
      {GROUPS.map((g) => (
        <div key={g.title}>
          <h3 className={s.label}>{g.title}</h3>
          <div className={s.fieldGrid}>
            {g.fields.map((f) => (
              <div key={f.key}>
                <label className={s.label} htmlFor={`oi-${f.key}`}>{f.label}</label>
                <input
                  id={`oi-${f.key}`}
                  type={f.type ?? "text"}
                  inputMode={f.inputMode}
                  value={vals[f.key]}
                  onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
                  maxLength={200}
                  className={s.field}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
      {msg?.error && <p className={k.error} role="alert">{msg.error}</p>}
      {msg?.saved && <p className={k.muted} role="status">Saved.</p>}
      <div className={s.footer}>
        <button type="submit" disabled={pending} className={`${k.btn} ${k.btnPrimary}`}>{pending ? "Saving..." : "Save"}</button>
      </div>
    </form>
  );
}
