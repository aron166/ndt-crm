/**
 * No view in the address = the list, on every device: the sale line above it shows the stages the board used to be
 * opened for, and a finger cannot drag cards. ?view=board opens the board anywhere. What is over is only a list.
 */
export const opensAsList = (view: string | undefined): boolean => view === "queue" || view == null || isOver(view);
/** The address of the closed ones from before they were a view of the list. */
export const isOver = (view: string | null | undefined): boolean => view === "closed" || view === "converted";

type Params = { get(key: string): string | null };
const KEPT = ["view", "owner", "tier"];
const kept = (p: Params) => KEPT.flatMap((k) => { const v = p.get(k); return v ? [[k, v]] : []; });

/** What a card puts in the lead's address, so the lead can lead back to the same board. */
export const boardParams = (board: Params): string => new URLSearchParams([["from", "board"], ...kept(board)]).toString();
/** And back: the board as it was filtered. */
export const boardHref = (lead: Params): string => `/leads?${new URLSearchParams(kept(lead))}`;
