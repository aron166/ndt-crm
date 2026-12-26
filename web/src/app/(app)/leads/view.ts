type Params = { get(key: string): string | null };
/** What the board is filtered by: the same words in the address as the list has (table/rows.ts). */
const KEPT = ["view", "show", "kind", "day", "source", "owner", "tier", "q"];
const kept = (p: Params) => KEPT.flatMap((k) => { const v = p.get(k); return v ? [[k, v]] : []; });

/** What a card puts in the lead's address, so the lead can lead back to the same board. */
export const boardParams = (board: Params): string => new URLSearchParams([["from", "board"], ...kept(board)]).toString();
/** And back: the board as it was filtered. */
export const boardHref = (lead: Params): string => `/leads?${new URLSearchParams(kept(lead))}`;
