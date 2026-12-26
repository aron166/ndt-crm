"use client";

import { Check } from "lucide-react";
import s from "./tick.module.css";

/** The circle before a task: press it and the task is done, press it again and it is open. */
export function Tick({ done, title, onClick, disabled }: { done: boolean; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={s.tick} data-done={done || undefined} aria-label={done ? `Reopen: ${title}` : `Done: ${title}`} title={done ? "Reopen" : "Done"} disabled={disabled} onClick={onClick}>
      <span><Check size={12} strokeWidth={3} aria-hidden /></span>
    </button>
  );
}
