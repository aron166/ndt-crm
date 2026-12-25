// Pure phone helpers, safe in client code.

/** Imported cells can hold several numbers in one field ("+36...:::+36..."): a dialler needs one. */
const SEPARATOR = /:::|[;,\n]/;

/** Every number of one field; anything but text is none (JSON custom fields reach here too). */
export const splitPhones = (field: unknown): string[] => (typeof field === "string" ? field : "").split(SEPARATOR).map((p) => p.trim()).filter(Boolean);

/**
 * The first usable number of the candidates, in order: the contact's work phone, then the person's own.
 * A blank string counts as missing (`??` alone would let "" hide a good number).
 */
export function firstPhone(...candidates: (string | null | undefined)[]): string | null {
  for (const c of candidates) {
    const hit = splitPhones(c).find((p) => telHref(p));
    if (hit) return hit;
  }
  return null;
}

/** `tel:` target, or null when there is nothing to dial. */
export function telHref(phone: string | null | undefined): string | null {
  const one = phone?.split(SEPARATOR).find((p) => /\d/.test(p)) ?? "";
  // "+36 (0)30 ...": the bracketed zero is not dialled after a country code.
  const d = one.replace(/^(\s*(?:\+|00)\d+\s*)\(0\)/, "$1").replace(/[^\d+]/g, "");
  if (d.replace(/\D/g, "").length < 6) return null;
  // "36301234567" without the plus is not a valid domestic number: dial it as international.
  return `tel:${/^36\d{8,9}$/.test(d) ? `+${d}` : d}`;
}
