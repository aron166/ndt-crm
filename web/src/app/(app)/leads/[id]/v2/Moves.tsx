"use client";

import { Phone } from "lucide-react";
import { telHref } from "@/lib/phone";
import type { Move, NextMoves } from "@/lib/leads/next-move";
import s from "./lead2.module.css";

/** One main button, at most two quiet ones. A call is a real tel: link, so the phone dials while the page opens call mode. */
export function Moves({ moves, phone, pending, onRun }: { moves: NextMoves; phone: string | null; pending: boolean; onRun: (m: Move) => void }) {
  if (!moves.main) return <p className={s.last}>{/* PROPOSAL copy */}Megnyerve, nincs több teendő.</p>;
  const tel = telHref(phone);
  const button = (m: Move, main: boolean) => {
    const cls = `${s.move} ${main ? s.moveMain : ""}`;
    if (m.kind !== "call" || !tel) return <button key={m.key} type="button" className={cls} disabled={pending} onClick={() => onRun(m)}><span>{m.label}{m.hint && <small className={s.hint}>{m.hint}</small>}</span></button>;
    return (
      <a
        key={m.key} href={tel} className={cls}
        onClick={(e) => {
          // A desktop browser has nothing to dial with: it only switches to call mode.
          if (!window.matchMedia("(pointer: coarse)").matches) e.preventDefault();
          onRun(m);
        }}
      >
        <Phone size={18} aria-hidden />{m.label}
      </a>
    );
  };
  return (
    <div className={s.moves}>
      {button(moves.main, true)}
      {moves.quiet.length > 0 && <div className={s.quiet}>{moves.quiet.map((m) => button(m, false))}</div>}
    </div>
  );
}
