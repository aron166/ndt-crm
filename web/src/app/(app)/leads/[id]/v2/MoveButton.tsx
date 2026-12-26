import { Plus } from "lucide-react";
import type { Move } from "@/lib/leads/next-move";
import s from "./move-button.module.css";

/** A step of the sale as a button: its word, and which offer or visit it is about where there is room. */
export function MoveButton({ move, main, pending, onRun }: { move: Move; main?: boolean; pending: boolean; onRun: (m: Move) => void }) {
  return (
    <button type="button" className={`btn ${main ? "primary" : `ghost ${s.quiet}`} ${s.move}`} disabled={pending} onClick={() => onRun(move)}>
      {main && move.kind === "offer" && <Plus aria-hidden />}<span className={s.word}>{move.label}</span>{move.hint && main && <span className={s.hint}>{move.hint}</span>}
    </button>
  );
}
