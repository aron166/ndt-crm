// Hungarian copy is PROPOSAL until Áron approves it.
"use client";

import { useState, useTransition } from "react";
import { saveOfferIssuer } from "@/app/actions/offer-issuer";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";

type Vals = Parameters<typeof saveOfferIssuer>[0];
type Key = keyof Vals;

const GROUPS: { title: string; fields: { key: Key; label: string; type?: string; inputMode?: "tel" }[] }[] = [
  {
    title: "Márka",
    fields: [
      { key: "brand", label: "Márkanév" },
      { key: "website", label: "Weboldal" },
      { key: "email", label: "E-mail", type: "email" },
      { key: "phone", label: "Telefonszám", inputMode: "tel" },
    ],
  },
  {
    title: "Cégadatok",
    fields: [
      { key: "legalName", label: "Cégnév" },
      { key: "address", label: "Székhely" },
      { key: "taxNumber", label: "Adószám" },
      { key: "companyRegNo", label: "Cégjegyzékszám" },
      { key: "bankAccount", label: "Bankszámlaszám" },
    ],
  },
];

export function OfferIssuerForm({ initial }: { initial: Vals }) {
  const [vals, setVals] = useState<Vals>(initial);
  const [msg, setMsg] = useState<{ error?: string; saved?: true } | null>(null);
  const [pending, start] = useTransition();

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
      {msg?.saved && <p className={k.muted} role="status">Mentve.</p>}
      <div className={s.footer}>
        <button type="submit" disabled={pending} className={`${k.btn} ${k.btnPrimary}`}>{pending ? "Mentés..." : "Mentés"}</button>
      </div>
    </form>
  );
}
