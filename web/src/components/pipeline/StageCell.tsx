import type { ReactNode } from "react";
import s from "./stage-cell.module.css";

/** The stage in a table row: its small marks, then its word. On a phone the word comes first, so the marks end every row at the same edge. */
export function StageCell({ marks, children, quiet }: { marks?: ReactNode; children: ReactNode; /** Over: lost, cancelled. */ quiet?: boolean }) {
  return <span className={s.cell} data-quiet={quiet || undefined}>{marks}<span className={s.word}>{children}</span></span>;
}
