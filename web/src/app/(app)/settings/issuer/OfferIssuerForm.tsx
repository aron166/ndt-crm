"use client";

import { useState } from "react";
import { saveOfferIssuer } from "@/app/actions/offer-issuer";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Field } from "@/components/frame/Field";
import { FormEnd, type FormResult } from "@/components/frame/FormEnd";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

type Vals = Parameters<typeof saveOfferIssuer>[0];
type Key = keyof Vals;

const GROUPS: { title: string; hint: string; fields: { key: Key; label: string; type?: string; inputMode?: "tel" }[] }[] = [
  {
    title: "Brand",
    hint: "On every offer.",
    fields: [
      { key: "brand", label: "Brand name" },
      { key: "website", label: "Website" },
      { key: "email", label: "Email", type: "email" },
      { key: "phone", label: "Phone number", inputMode: "tel" },
    ],
  },
  {
    title: "Company details",
    hint: "On the offer only when filled in.",
    fields: [
      { key: "legalName", label: "Company name" },
      { key: "address", label: "Registered address" },
      { key: "taxNumber", label: "Tax number" },
      { key: "companyRegNo", label: "Company registration number" },
      { key: "bankAccount", label: "Bank account" },
    ],
  },
];

export function OfferIssuerForm({ business, initial }: { /** The name of the business in the menu. It is not changed here. */ business: string; initial: Vals }) {
  const [vals, setVals] = useState<Vals>(initial);
  const [msg, setMsg] = useState<FormResult>(null);
  const [pending, start] = useBusy(() => setMsg({ error: NOT_SAVED }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveOfferIssuer(vals);
      setMsg("error" in res && res.error ? { error: res.error } : { saved: true });
    });
  }

  return (
    <form onSubmit={submit}>
      <Section title="Business"><Facts><Fact label="Name">{business}</Fact></Facts></Section>
      {GROUPS.map((g, i) => (
        <Section key={g.title} title={g.title} count={g.hint}>
          <div className={f.form}>
            <div className={f.grid}>
              {g.fields.map((x) => (
                <Field key={x.key} label={x.label}>
                  <input type={x.type ?? "text"} inputMode={x.inputMode} value={vals[x.key]} onChange={(e) => setVals({ ...vals, [x.key]: e.target.value })} maxLength={200} className="input-ds" />
                </Field>
              ))}
            </div>
            {i === GROUPS.length - 1 && <FormEnd result={msg} pending={pending} />}
          </div>
        </Section>
      ))}
    </form>
  );
}
