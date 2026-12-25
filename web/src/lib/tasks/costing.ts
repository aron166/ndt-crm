// Cost values stored on tasks (quantity x unit rate, HUF). They are no longer shown or typed in, but saving a task keeps them.

/**
 * Billable amount for a cost line = quantity × unit rate, in HUF.
 * Returns null when either input is missing/invalid (an incomplete line is not
 * billable). Rounded to whole HUF (Hungarian invoicing has no fillér in practice).
 */
export function computeCostAmount(
  quantity: number | null | undefined,
  unitRate: number | null | undefined,
): number | null {
  if (quantity == null || unitRate == null) return null;
  if (!Number.isFinite(quantity) || !Number.isFinite(unitRate)) return null;
  return Math.round(quantity * unitRate);
}

/**
 * Prisma Decimal → number for crossing the RSC→client boundary. Use this for the
 * cost fields when a page passes raw Prisma tasks to a client component (so Date
 * fields stay Date — serializeDates would stringify them and break `.toISOString()`).
 */
export function numFromDecimal(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const n = Number(v as { toString(): string });
  return Number.isFinite(n) ? n : null;
}

/** Map a task's three Decimal cost fields to numbers, leaving everything else intact. */
export function serializeTaskCost<
  T extends { costQuantity?: unknown; costUnitRate?: unknown; costAmount?: unknown },
>(
  t: T,
): Omit<T, "costQuantity" | "costUnitRate" | "costAmount"> & {
  costQuantity: number | null;
  costUnitRate: number | null;
  costAmount: number | null;
} {
  return {
    ...t,
    costQuantity: numFromDecimal(t.costQuantity),
    costUnitRate: numFromDecimal(t.costUnitRate),
    costAmount: numFromDecimal(t.costAmount),
  };
}
