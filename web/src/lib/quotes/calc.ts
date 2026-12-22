// NDT quote (árajánlat) math. Pure, DB-free. A quote is a list of line items,
// each priced from the cost codes + rate card (decisions.md #15 — measure
// everything, every value dynamic). This file computes line amounts and the
// net / VAT / gross totals that get STORED on the quote at save time, so a sent
// quote stays an immutable figure even if the rate card later changes.
import { computeCostAmount } from "../tasks/costing";

export interface QuoteLineInput {
  costCode?: string | null;
  description?: string | null;
  quantity?: number | null;
  unit?: string | null;
  unitRate?: number | null;
  /** false = unchecked in the editor: kept on the quote, not printed, not counted. */
  included?: boolean | null;
}

/** Offer-level discount, stored in quotes.meta.discount. */
export interface QuoteDiscount {
  type: "percent" | "amount";
  value: number;
  label?: string | null;
}

export interface QuoteTotals {
  /** Sum of the included line amounts, before discount, in HUF. */
  subtotal: number;
  /** Discount in HUF (positive number), 0 when none. */
  discount: number;
  /** subtotal - discount, never below 0. This is what is stored as netAmount. */
  net: number;
  /** ÁFA on the discounted net at `vatRate` %, rounded to whole HUF. */
  vat: number;
  /** net + vat. */
  gross: number;
}

/**
 * Billable amount for a single line = quantity × unit rate, in whole HUF.
 * Reuses the same rounding rule as task costing. A line missing quantity or rate
 * isn't billable yet → 0 (so an in-progress draft still totals cleanly).
 */
export function lineAmount(line: QuoteLineInput): number {
  return computeCostAmount(line.quantity, line.unitRate) ?? 0;
}

/** Net total across the included lines (sum of line amounts), in whole HUF. */
export function netTotal(lines: ReadonlyArray<QuoteLineInput>): number {
  return lines.reduce((sum, l) => sum + (l.included === false ? 0 : lineAmount(l)), 0);
}

/** Hungarian error for an invalid discount against the pre-discount net, else null. PROPOSAL copy. */
export function discountError(d: QuoteDiscount | null | undefined, subtotal: number): string | null {
  if (!d) return null;
  if ((d.label?.length ?? 0) > 100) return "A kedvezmény felirata legfeljebb 100 karakter lehet.";
  if (!Number.isFinite(d.value) || d.value < 0) return "A kedvezmény nem lehet negatív.";
  if (d.type === "percent" && d.value > 100) return "A kedvezmény legfeljebb 100% lehet.";
  if (d.type === "amount" && d.value > Math.max(0, subtotal)) return "A kedvezmény nem lehet nagyobb a nettó összegnél.";
  return null;
}

/**
 * Lead-generated offers (template set) render from lib/offers/pdf.tsx, which knows no discount or
 * unchecked line; refusing both here keeps their stored totals equal to their PDF (Vanda #222-1).
 */
export function templateQuoteEditError(
  template: string | null,
  input: { discount?: QuoteDiscount | null; lines: ReadonlyArray<{ included?: boolean | null }> },
): string | null {
  if (!template) return null;
  if (input.discount || input.lines.some((l) => l.included === false)) return "Leadből készült ajánlaton nem adható kedvezmény, és tétel sem kapcsolható ki.";
  return null;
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

/**
 * Net / VAT / gross for a quote. `vatRate` is a percentage (Hungarian default 27).
 * VAT and gross are rounded to whole HUF (no fillér in practice).
 */
export function quoteTotals(
  lines: ReadonlyArray<QuoteLineInput>,
  vatRate: number,
  discount?: QuoteDiscount | null,
): QuoteTotals {
  const subtotal = netTotal(lines);
  const disc = discountAmount(discount, subtotal);
  const net = Math.max(0, subtotal - disc);
  const rate = Number.isFinite(vatRate) && vatRate > 0 ? vatRate : 0;
  const vat = Math.round((net * rate) / 100);
  return { subtotal, discount: disc, net, vat, gross: net + vat };
}

/**
 * Net subtotals grouped by cost code (KID/MRD/DOD/SZD/VIZSGALAT), preserving the
 * order lines appear in. Lines without a code fall under an empty-string bucket.
 * Useful for the quote document's per-method breakdown.
 */
export function subtotalsByCode(
  lines: ReadonlyArray<QuoteLineInput>,
): { code: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const line of lines) {
    if (line.included === false) continue;
    const code = line.costCode ?? "";
    totals.set(code, (totals.get(code) ?? 0) + lineAmount(line));
  }
  return [...totals.entries()].map(([code, amount]) => ({ code, amount }));
}
