// PURE, safe for client components. The rules a business may change about its own selling (V2 spec-changes, rule 3): deadlines and
// what has to be known before an offer. What "accepted" means is not one of them. Kept in tenants.settings.salesRules.
import { z } from "zod";

export const SALES_RULES_KEY = "salesRules";

export interface SalesRules {
  /** Working hours until a new enquiry has to be called. */
  firstCallHours: number;
  /** Working days until an offer that was asked for has to be out. */
  offerDays: number;
  /** The days after an offer went out when we call about it, the first one first. */
  followUpDays: number[];
  /** Days a customer has to pay an invoice, filled in when the invoice is written down. */
  paymentDays: number;
  /** An offer to a company needs a person marked "Decides" on the opportunity. */
  deciderBeforeOffer: boolean;
}

export const DEFAULT_RULES: SalesRules = { firstCallHours: 1, offerDays: 1, followUpDays: [2, 5, 10], paymentDays: 8, deciderBeforeOffer: false };

const whole = (min: number, max: number, what: string) => {
  const error = `${what}: a whole number from ${min} to ${max}`;
  return z.number({ error }).int(error).min(min, error).max(max, error);
};
const DAYS = "Follow-up calls: one to five days from 1 to 60, for example 2, 5, 10";
export const salesRulesSchema = z.object({
  firstCallHours: whole(1, 8, "First call"),
  offerDays: whole(1, 30, "Offer"),
  followUpDays: z.array(z.number({ error: DAYS }).int(DAYS).min(1, DAYS).max(60, DAYS), { error: DAYS }).min(1, DAYS).max(5, DAYS).transform((d) => [...new Set(d)].sort((a, b) => a - b)),
  paymentDays: whole(1, 120, "Payment"),
  deciderBeforeOffer: z.boolean(),
}).strict();

/** The saved rules over the defaults. A value that is not valid is left out on its own. */
export function rulesFromSettings(settings: unknown): SalesRules {
  const raw = (settings as Record<string, unknown> | null)?.[SALES_RULES_KEY];
  if (!raw || typeof raw !== "object") return DEFAULT_RULES;
  const own: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(salesRulesSchema.shape)) {
    const r = field.safeParse((raw as Record<string, unknown>)[key]);
    if (r.success) own[key] = r.data;
  }
  return { ...DEFAULT_RULES, ...own };
}
