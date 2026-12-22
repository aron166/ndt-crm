// PROPOSAL copy
const SOURCE_LABEL: Record<string, string> = {
  explee: "E-mail kampány", cold_email: "E-mail kampány", corvid: "Corvid", web: "Weboldal", web_form: "Weboldal", landing: "Weboldal",
  telefon: "Telefon", phone: "Telefon", meta: "Hirdetés", facebook: "Hirdetés", google: "Hirdetés", referral: "Ajánlás", manual: "Kézzel felvéve",
};
export const SOURCES = Object.keys(SOURCE_LABEL);
/** One name per door, whatever the sender called it. An unknown one keeps its own name, so it is noticed. */
export function sourceLabel(source: string | null, channel: string | null): string {
  for (const s of [source, channel]) { const l = SOURCE_LABEL[(s ?? "").trim().toLowerCase()]; if (l) return l; }
  return source?.trim() || channel?.trim() || "Ismeretlen";
}
