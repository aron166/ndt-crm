"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { en } from "@/lib/en";
import { createLeadOfferAction } from "@/app/actions/offers";
import { OFFER_TEMPLATES, OFFER_TEMPLATE_LABEL, type OfferTemplate } from "@/lib/offers/offer";
import type { CompanyMatch } from "@/lib/offers/service";
import pad from "./detail/lead.module.css";
import s from "./v2/lead2.module.css";
import { useBusy } from "@/lib/use-busy";

const DEFAULT_TEMPLATE: Record<string, OfferTemplate> = { rental: "rental", purchase: "purchase" };

/** What and how much. The rest of the offer (texts, issuer, dates) comes from the settings.*/
export function OfferForm({ leadId, offerType, needsCompany = false, demo = false, onDone, onCancel }: {
  /** Neither a company nor a person is on it: the offer has to be for somebody, so it is asked here. */
  needsCompany?: boolean;
  /** Opened by "Offer a demo". */
  demo?: boolean;
  leadId: number; offerType: string | null; onDone: () => void; onCancel: () => void;
}) {
  const [template, setTemplate] = useState<OfferTemplate>(demo ? "demo" : DEFAULT_TEMPLATE[offerType ?? ""] ?? "big_service");
  const [price, setPrice] = useState("");
  const [areaM2, setAreaM2] = useState("");
  const [months, setMonths] = useState("");
  const [company, setCompany] = useState("");
  /** Companies that have the typed name already: one is picked, or a new one is made. */
  const [matches, setMatches] = useState<CompanyMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy();
  const net = Number(price.replace(/\D/g, ""));
  const typed = price !== "";
  // The demo has a list price; every other offer needs one typed here.
  const listPrice = template === "demo";
  const blocked = pending || (!listPrice && net <= 0) || (needsCompany && company.trim().length < 2) || (template === "rental" && !(Number(months) >= 1));

  function create(pick: { companyId?: number; newCompany?: boolean } = {}) {
    setError(null);
    startTransition(async () => {
      const res = await createLeadOfferAction(leadId, {
        template,
        companyName: needsCompany ? company.trim() : undefined,
        ...pick,
        netHuf: typed ? net : undefined,
        areaM2: template === "big_service" && areaM2 ? Number(areaM2) : undefined,
        months: template === "rental" && months ? Number(months) : undefined,
      });
      if ("error" in res) { setError(res.error); return; }
      if ("matches" in res) { setMatches(res.matches); return; }
      onDone();
    });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); create(); }} className={s.offerForm} aria-label="Create an offer">
      <h2 className={s.h2}>Create an offer</h2>
      <label className={s.field}>
        What is the offer for?
        <select className={s.select} value={template} onChange={(e) => setTemplate(e.target.value as OfferTemplate)}>
          {OFFER_TEMPLATES.map((t) => <option key={t} value={t}>{en(OFFER_TEMPLATE_LABEL[t])}</option>)}
        </select>
      </label>
      <label className={s.field}>
        {listPrice ? "Net price, Ft (0 for free, empty for the list price)" : template === "rental" ? "Net price for the whole period, Ft" : "Net price, Ft"}
        <Input
          inputMode="numeric" autoComplete="off" required={!listPrice} className={s.price} value={price} autoFocus
          onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 10); setPrice(n ? new Intl.NumberFormat("en-GB", { useGrouping: "always" } as Intl.NumberFormatOptions).format(Number(n)) : ""); }}
        />
      </label>
      {template === "big_service" && (
        <label className={s.field}>Area, m² (optional)<Input type="number" inputMode="decimal" min={0} step="any" value={areaM2} onChange={(e) => setAreaM2(e.target.value)} /></label>
      )}
      {template === "rental" && (
        <label className={s.field}>For how many months?<Input type="number" inputMode="numeric" required min={1} max={120} step={1} value={months} onChange={(e) => setMonths(e.target.value)} /></label>
      )}
      {needsCompany && (
        <label className={s.field}>Company name<Input autoComplete="off" required minLength={2} maxLength={200} value={company} onChange={(e) => { setCompany(e.target.value); setMatches([]); }} /></label>
      )}
      {matches.length > 0 && (
        <div className={s.ask} role="group" aria-label="A company with this name exists">
          <h3 className={s.h3}>A company with this name exists. Is the offer for it?</h3>
          <div className={pad.pad}>
            {matches.map((c) => <button key={c.id} type="button" disabled={blocked} onClick={() => create({ companyId: c.id })}>{c.name}, {c.city ?? "no town given"}</button>)}
            <button type="button" disabled={blocked} onClick={() => create({ newCompany: true })}>No, this is a new company</button>
          </div>
        </div>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.formEnd}>
        <Button type="submit" size="lg" className={s.grow} disabled={blocked}>{pending ? "Creating…" : "Create the offer"}</Button>
        <Button type="button" size="lg" variant="outline" disabled={pending} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
