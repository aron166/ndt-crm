// The discount of an old hand-built offer (árajánlat). Pure, DB-free. The totals are stored on the offer.

/** Offer-level discount, stored in quotes.meta.discount. */
export interface QuoteDiscount {
  type: "percent" | "amount";
  value: number;
  label?: string | null;
}

/** Discount in whole HUF, clamped to 0..subtotal so the net never goes below 0. */
export function discountAmount(d: QuoteDiscount | null | undefined, subtotal: number): number {
  if (!d || !Number.isFinite(d.value) || d.value <= 0 || subtotal <= 0) return 0;
  const raw = d.type === "percent" ? Math.round((subtotal * Math.min(d.value, 100)) / 100) : Math.round(d.value);
  return Math.min(raw, subtotal);
}

/** Line label on the document: the custom label, else "Kedvezmény", with the percent when percent-based. */
export function discountLabel(d: QuoteDiscount): string {
  const label = d.label?.trim() || "Kedvezmény";
  return d.type === "percent" && !d.label?.trim() ? `${label} (${new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 2 }).format(d.value)}%)` : label;
}
