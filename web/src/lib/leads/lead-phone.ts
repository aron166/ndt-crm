import { firstPhone, splitPhones, telHref } from "@/lib/phone";

/** Set on the open leads of a person whose number we corrected by hand; `contact_phone` stays what the form sent. */
export const CORRECTED_PHONE = "corrected_phone";

interface PhoneSource {
  customFields?: unknown;
  contact?: { phone?: string | null; person?: { phone?: string | null } | null } | null;
}

/**
 * The numbers of a lead, the one to dial first: what we corrected by hand, then what came with this lead, then what we knew
 * before. A person keeps one contact over many leads, so the number on the contact can be years old.
 */
export function leadPhones(lead: PhoneSource): string[] {
  const cf = (lead.customFields ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  return [cf[CORRECTED_PHONE], cf.contact_phone, lead.contact?.phone, lead.contact?.person?.phone].flatMap(splitPhones).filter((p) => {
    const tail = (telHref(p) ?? "").replace(/\D/g, "").slice(-9); // "+36 30 ..." and "06 30 ..." are one number
    if (!tail || seen.has(tail)) return false;
    seen.add(tail);
    return true;
  });
}

export const leadPhone = (lead: PhoneSource): string | null => firstPhone(...leadPhones(lead));
