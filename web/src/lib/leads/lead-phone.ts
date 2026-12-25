import { firstPhone, splitPhones, telHref } from "@/lib/phone";

/** Set on the leads of a person whose number we corrected by hand; `contact_phone` stays what the form sent. */
export const CORRECTED_PHONE = "corrected_phone";

/** Leads of this app carry a number it looked up, not one the person sent us. */
export const EXPLEE_APP = "explee";

/** "+36 30 ..." and "06 30 ..." are one number; "" when there is nothing to dial. */
const tail = (phone: string) => (telHref(phone) ?? "").replace(/\D/g, "").slice(-9);
export const samePhone = (a: string | null | undefined, b: string | null | undefined): boolean => tail(a ?? "") === tail(b ?? "");

interface PhoneSource {
  /** Required, so that no page can leave it out and dial a looked-up number first. */
  sourceApp: string | null;
  customFields?: unknown;
  contact?: { phone?: string | null; person?: { phone?: string | null } | null } | null;
}

/**
 * The numbers of a lead, the one to dial first: what we corrected by hand, then what came with this lead, then what we knew
 * before. A person keeps one contact over many leads, so the number on the contact can be years old. A number that Explee
 * looked up (or found in a mail) comes last: it is a guess next to one we had.
 */
export function leadPhones(lead: PhoneSource): string[] {
  const cf = (lead.customFields ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const known = [lead.contact?.phone, lead.contact?.person?.phone];
  const inOrder = lead.sourceApp === EXPLEE_APP ? [...known, cf.contact_phone] : [cf.contact_phone, ...known];
  return [cf[CORRECTED_PHONE], ...inOrder].flatMap(splitPhones).filter((p) => {
    const number = tail(p);
    if (!number || seen.has(number)) return false;
    seen.add(number);
    return true;
  });
}

export const leadPhone = (lead: PhoneSource): string | null => firstPhone(...leadPhones(lead));
