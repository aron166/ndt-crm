"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createLeadOfferAction } from "@/app/actions/offers";
import { OFFER_TEMPLATES, OFFER_TEMPLATE_LABEL, type OfferTemplate } from "@/lib/offers/offer";
import type { CompanyMatch } from "@/lib/offers/service";
import pad from "./detail/lead.module.css";
import s from "./v2/lead2.module.css";

const DEFAULT_TEMPLATE: Record<string, OfferTemplate> = { rental: "rental", purchase: "purchase" };

/** What and how much. The rest of the offer (texts, issuer, dates) comes from the settings. PROPOSAL copy. */
export function OfferForm({ leadId, offerType, needsCompany = false, onDone, onCancel }: {
  /** The lead came without a company: the offer cannot be made without one, so it is asked here. */
  needsCompany?: boolean;
  leadId: number; offerType: string | null; onDone: () => void; onCancel: () => void;
}) {
  const [template, setTemplate] = useState<OfferTemplate>(DEFAULT_TEMPLATE[offerType ?? ""] ?? "big_service");
  const [price, setPrice] = useState("");
  const [areaM2, setAreaM2] = useState("");
  const [months, setMonths] = useState("");
  const [company, setCompany] = useState("");
  /** Companies that have the typed name already: one is picked, or a new one is made. */
  const [matches, setMatches] = useState<CompanyMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const net = Number(price.replace(/\D/g, ""));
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
        netHuf: net > 0 ? net : undefined,
        areaM2: template === "big_service" && areaM2 ? Number(areaM2) : undefined,
        months: template === "rental" && months ? Number(months) : undefined,
      });
      if ("error" in res) { setError(res.error); return; }
      if ("matches" in res) { setMatches(res.matches); return; }
      onDone();
    });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); create(); }} className={s.offerForm} aria-label="Ajánlat készítése">
      <h2 className={s.h2}>Ajánlat készítése</h2>
      <label className={s.field}>
        Mire kér ajánlatot?
        <select className={s.select} value={template} onChange={(e) => setTemplate(e.target.value as OfferTemplate)}>
          {OFFER_TEMPLATES.map((t) => <option key={t} value={t}>{OFFER_TEMPLATE_LABEL[t]}</option>)}
        </select>
      </label>
      <label className={s.field}>
        {listPrice ? "Nettó ár, Ft (üresen a listaár)" : template === "rental" ? "Nettó ár a teljes időszakra, Ft" : "Nettó ár, Ft"}
        <Input
          inputMode="numeric" autoComplete="off" required={!listPrice} className={s.price} value={price} autoFocus
          onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 10); setPrice(n ? new Intl.NumberFormat("hu-HU", { useGrouping: "always" } as Intl.NumberFormatOptions).format(Number(n)) : ""); }}
        />
      </label>
      {template === "big_service" && (
        <label className={s.field}>Terület, m² (nem kötelező)<Input type="number" inputMode="decimal" min={0} step="any" value={areaM2} onChange={(e) => setAreaM2(e.target.value)} /></label>
      )}
      {template === "rental" && (
        <label className={s.field}>Hány hónapra?<Input type="number" inputMode="numeric" required min={1} max={120} step={1} value={months} onChange={(e) => setMonths(e.target.value)} /></label>
      )}
      {needsCompany && (
        <label className={s.field}>Cég neve (magánszemélynél a saját neve)<Input autoComplete="off" required minLength={2} maxLength={200} value={company} onChange={(e) => { setCompany(e.target.value); setMatches([]); }} /></label>
      )}
      {matches.length > 0 && (
        <div className={s.ask} role="group" aria-label="Ilyen nevű cég már van">
          <h3 className={s.h3}>Ilyen nevű cég már van. Neki szól az ajánlat?</h3>
          <div className={pad.pad}>
            {matches.map((c) => <button key={c.id} type="button" disabled={blocked} onClick={() => create({ companyId: c.id })}>{c.name}, {c.city ?? "város nincs megadva"}</button>)}
            <button type="button" disabled={blocked} onClick={() => create({ newCompany: true })}>Nem, ez egy új cég</button>
          </div>
        </div>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.formEnd}>
        <Button type="submit" size="lg" className={s.grow} disabled={blocked}>{pending ? "Készül…" : "Ajánlat elkészítése"}</Button>
        <Button type="button" size="lg" variant="outline" disabled={pending} onClick={onCancel}>Mégse</Button>
      </div>
    </form>
  );
}
