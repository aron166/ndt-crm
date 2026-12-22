/**
 * No view in the address = the board (Aron 2026-11-10: a lead is not a call), except on a phone: a finger cannot drag
 * its cards, so there the same leads come as a list. ?view=board and ?view=queue open either one anywhere.
 */
export function opensAsList(view: string | undefined, userAgent: string | null): boolean {
  return view === "queue" || (view == null && /Mobi/i.test(userAgent ?? ""));
}
