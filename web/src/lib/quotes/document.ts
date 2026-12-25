// Pure document model for the hand-built árajánlat PDF (lib/quotes/pdf.tsx lays it out).
// Issuer facts come from tenants.settings.offers.issuer (lib/offers/offer.ts, editable at
// /settings/issuer) over the BetonRadar defaults; legal lines print only when filled.
// Totals are the STORED quote figures; only the discount line is derived for display.
import type { QuoteDTO } from "@/app/actions/quotes";
import type { OfferConfig } from "@/lib/offers/offer";
import { discountAmount, discountLabel, type QuoteDiscount } from "./calc";

type Issuer = OfferConfig["issuer"];

/** quotes.meta keys this module owns: the discount and the positions of unchecked lines. */
export function readQuoteMeta(meta: unknown): { discount: QuoteDiscount | null; excluded: number[] } {
  const m = (meta && typeof meta === "object" ? meta : {}) as Record<string, unknown>;
  const d = m.discount as Record<string, unknown> | undefined;
  const discount: QuoteDiscount | null =
    d && (d.type === "percent" || d.type === "amount") && typeof d.value === "number" && Number.isFinite(d.value)
      ? { type: d.type, value: d.value, ...(typeof d.label === "string" && d.label.trim() ? { label: d.label } : {}) }
      : null;
  const excluded = Array.isArray(m.excluded) ? m.excluded.filter((n): n is number => Number.isInteger(n)) : [];
  return { discount, excluded };
}

export interface QuoteDocRow {
  code: string;
  description: string;
  quantity: number | null;
  unit: string;
  unitRate: number | null;
  amount: number;
}

/** What is printed and shown: the ticked lines and the stored totals. */
interface QuoteFigures {
  rows: QuoteDocRow[];
  discountRow: { label: string; amount: number } | null;
  subtotal: number;
  net: number;
  vatRate: number;
  vat: number;
  gross: number;
}

export interface QuoteDocModel extends QuoteFigures {
  issuerName: string;
  /** Lines under the issuer name in the Ajánlattevő block, only the filled ones. */
  issuerLines: string[];
  footer: string;
}

export function quoteFigures(quote: QuoteDTO): QuoteFigures {
  const rows = quote.items
    .filter((i) => i.included !== false)
    .map((i) => ({ code: i.costCode ?? "", description: i.description, quantity: i.quantity, unit: i.unit ?? "", unitRate: i.unitRate, amount: i.amount }));
  const subtotal = rows.reduce((s, r) => s + r.amount, 0);
  const disc = quote.discount ? discountAmount(quote.discount, subtotal) : 0;
  return {
    rows,
    discountRow: quote.discount && disc > 0 ? { label: discountLabel(quote.discount), amount: -disc } : null,
    subtotal,
    net: quote.netAmount,
    vatRate: quote.vatRate,
    vat: quote.vatAmount,
    gross: quote.grossAmount,
  };
}

export function quoteDocModel(quote: QuoteDTO, issuer: Issuer): QuoteDocModel {
  const issuerName = issuer.brand ?? "BetonRadar";
  const issuerLines = [
    issuer.legalName,
    issuer.address,
    issuer.taxNumber ? `Adószám: ${issuer.taxNumber}` : null,
    issuer.companyRegNo ? `Cégjegyzékszám: ${issuer.companyRegNo}` : null,
    issuer.bankAccount ? `Bankszámla: ${issuer.bankAccount}` : null,
    issuer.website,
    issuer.email,
    issuer.phone,
  ].filter((s): s is string => !!s);
  const footer = [issuerName, quote.quoteNumber, issuer.website, issuer.email].filter(Boolean).join(" · ")
    + " · Az árajánlat tájékoztató jellegű; az elfogadás nem minősül megrendelésnek.";
  return { issuerName, issuerLines, footer, ...quoteFigures(quote) };
}
