"use client";

import { useId } from "react";
import { Plus } from "lucide-react";
import s from "./new-menu.module.css";

/** The small "+": one place to start something new from any page. A native popover, so no menu library on every page. */
export function NewMenu({ onNewTask, onNewSale, off }: { onNewTask: () => void; onNewSale: () => void; off?: boolean }) {
  const id = useId();
  const item = (label: string, open: () => void) => (
    <button type="button" className={s.item} popoverTarget={id} popoverTargetAction="hide" onClick={open}>{label}</button>
  );
  return (
    <>
      <button type="button" className={s.plus} disabled={off} popoverTarget={id} aria-label="New" title="New"><Plus size={16} aria-hidden /></button>
      <div id={id} popover="auto" className={s.pop}>
        {item("New opportunity", onNewSale)}
        {item("New task", onNewTask)}
      </div>
    </>
  );
}
