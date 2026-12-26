import type { Move, NextMoves } from "@/lib/leads/next-move";

/** Ways to reach them stand in the band; what moves the sale stands in the header. */
const REACH: Move["kind"][] = ["call", "email", "contact", "schedule"];

export interface PlacedMoves {
  /** The main button of the header. */
  main: Move | null;
  /** Beside it where there is room. */
  quiet: Move[];
  /** Everything but the main one: nothing depends on the width of the window. */
  menu: Move[];
}

/** PURE: where the moves of a stage go on the page. The rule which of them comes first stays in nextMoves(). */
export function placeMoves({ main, quiet, more }: NextMoves): PlacedMoves {
  const all = [...(main ? [main] : []), ...quiet];
  const steps = all.filter((m) => !REACH.includes(m.kind));
  const first = steps[0] ?? null;
  return { main: first, quiet: steps.slice(1), menu: [...all.filter((m) => m !== first && !REACH.includes(m.kind)), ...more.filter((m) => !REACH.includes(m.kind))] };
}
